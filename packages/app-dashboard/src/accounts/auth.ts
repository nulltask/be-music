import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { anonymous } from 'better-auth/plugins/anonymous';
import { jwt } from 'better-auth/plugins/jwt';
import { passkey } from '@better-auth/passkey';
import { oauthProvider } from '@better-auth/oauth-provider';
import { accountsCookieOptions } from './cookies.ts';
import { logAuthMessage } from './auth-log.ts';
import { sessionReissue } from './session-reissue.ts';
import { LINKED_GUESTS_CLAIM, type TokenClaims, type UserInfoClaims } from '@be-music/service-auth-client/claims';
import { SIGN_IN_SCOPES } from '@be-music/service-auth-client/scopes';
import { drizzle } from 'drizzle-orm/d1';
import { eq, notInArray } from 'drizzle-orm';
import { createProfile, onAccountKept } from './profiles.ts';
import * as schema from './schema.ts';

export interface Env {
  DB: D1Database;
  BLOBS: R2Bucket;
  /** The Dashboard host, which is also the issuer origin: the issuer is `${AUTH_ORIGIN}/api/auth`. */
  AUTH_ORIGIN: string;
  BUILD_TIMESTAMP?: string;
  BUILD_REVISION?: string;
  SHOW_DONATE_LINK?: string;
  PASSKEY_RP_ID: string;
  /**
   * The site domain whose cookie carries the sign-in state Accounts shares with the services
   * (`@be-music/service-auth-client/shared-sign-in`). Unset, signing in or out stays on each host.
   */
  SHARED_SIGN_IN_DOMAIN?: string;
  /** JSON map of first-party client IDs to exact origins. */
  OIDC_CLIENTS: string;
  /** The Scoreboard's API audience. */
  API_AUDIENCE: string;
  /** The Registry's API audience: a resource of its own, so neither service accepts a token issued for the other. */
  REGISTRY_API_AUDIENCE?: string;
  BETTER_AUTH_SECRET: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}
const instances = new WeakMap<Env, ReturnType<typeof buildAuth>>();
export function createAuth(env: Env) {
  let instance = instances.get(env);
  if (!instance) {
    instance = buildAuth(env);
    instances.set(env, instance);
  }
  return instance;
}
function buildAuth(env: Env) {
  const db = drizzle(env.DB, { schema });
  const clients = JSON.parse(env.OIDC_CLIENTS) as Record<string, string>;
  const socialProviders: Parameters<typeof betterAuth>[0]['socialProviders'] = {};
  if (env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET)
    socialProviders.discord = {
      clientId: env.DISCORD_CLIENT_ID,
      clientSecret: env.DISCORD_CLIENT_SECRET,
      // The provider otherwise sends prompt=none, which Discord rejects until this app has been authorized.
      prompt: 'consent',
    };
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
    socialProviders.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      // This provider omits prompt unless one is set, so the first grant can show consent.
    };
  /** What both tokens say of the user: single values alone (`TokenClaims`), as every service keeps them in a cookie. */
  const claims = async (
    user: { id: string; name?: string; isAnonymous?: unknown } | null | undefined,
  ): Promise<TokenClaims> => {
    if (user) await createProfile(db, user.id, user.isAnonymous === true);
    const publicProfile = user
      ? await db.query.profile.findFirst({ where: eq(schema.profile.userId, user.id) })
      : undefined;
    return {
      'https://be-music.app/passkeys': user ? await db.$count(schema.passkey, eq(schema.passkey.userId, user.id)) : 0,
      'https://be-music.app/anonymous': user?.isAnonymous === true,
      'https://be-music.app/linked-guest-count': user
        ? await db.$count(schema.identityLink, eq(schema.identityLink.toUserId, user.id))
        : 0,
      ...(user ? { name: publicProfile?.displayName ?? user.name } : {}),
    };
  };
  /** What only the UserInfo answer says: the guests merged into the user, however many there are. */
  const userInfoClaims = async (user: { id: string }): Promise<UserInfoClaims> => {
    const guests = await db
      .select({ id: schema.identityLink.fromUserId })
      .from(schema.identityLink)
      .where(eq(schema.identityLink.toUserId, user.id));
    return { [LINKED_GUESTS_CLAIM]: guests.map(({ id }) => id) };
  };
  return betterAuth({
    baseURL: env.AUTH_ORIGIN,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    logger: { log: logAuthMessage },
    // Every ceremony takes place at the issuer origin. Never trust arbitrary subdomains or branch previews.
    trustedOrigins: [env.AUTH_ORIGIN],
    // Host-only cookies (`__Host-`), which no subdomain can overwrite (accounts/cookies.ts).
    advanced: accountsCookieOptions(env.AUTH_ORIGIN),
    database: drizzleAdapter(db, { provider: 'sqlite', schema }),
    account: {
      accountLinking: {
        // A signed-in user may attach Discord or Google even when that provider's email differs from the
        // account email, which is the usual case for guests and passkeys.
        trustedProviders: ['discord', 'google'],
        allowDifferentEmails: true,
      },
    },
    databaseHooks: {
      account: {
        create: {
          after: async (created) => {
            if (created.providerId !== 'discord' && created.providerId !== 'google') return;
            const [before] = await db
              .select({ isAnonymous: schema.user.isAnonymous })
              .from(schema.user)
              .where(eq(schema.user.id, created.userId));
            await db.update(schema.user).set({ isAnonymous: false }).where(eq(schema.user.id, created.userId));
            // A guest who keeps the account this way is welcomed again, to name the account they now keep.
            if (before?.isAnonymous === true) await onAccountKept(db, created.userId);
          },
        },
      },
    },
    socialProviders,
    disabledPaths: ['/token', '/update-user'],
    plugins: [
      anonymous({
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          await db
            .insert(schema.identityLink)
            .values({ fromUserId: anonymousUser.user.id, toUserId: newUser.user.id })
            .onConflictDoNothing();
          // Carry previous guest merges through a later account link as well.
          await db
            .update(schema.identityLink)
            .set({ toUserId: newUser.user.id })
            .where(eq(schema.identityLink.toUserId, anonymousUser.user.id));
        },
      }),
      sessionReissue(),
      passkey({ rpID: env.PASSKEY_RP_ID, rpName: 'Be-Music', origin: env.AUTH_ORIGIN }),
      jwt({ jwt: { issuer: `${env.AUTH_ORIGIN}/api/auth` }, jwks: { keyPairConfig: { alg: 'RS256' } } }),
      oauthProvider({
        loginPage: '/sign-in',
        consentPage: '/consent',
        scopes: [...SIGN_IN_SCOPES],
        grantTypes: ['authorization_code'],
        allowDynamicClientRegistration: false,
        clientPrivileges: () => false,
        resourcePrivileges: () => false,
        // Only explicitly provisioned public PKCE clients exist; each may ask for any first-party API resource.
        enforcePerClientResources: true,
        cachedTrustedClients: new Set(Object.keys(clients)),
        customIdTokenClaims: ({ user }) => claims(user),
        customAccessTokenClaims: ({ user }) => claims(user),
        customUserInfoClaims: ({ user }) => userInfoClaims(user),
        // The services ask over a Service Binding, which names no client address: all of them would share one count.
        // An answer takes a valid access token.
        rateLimit: { userinfo: false },
      }),
    ],
  });
}

/** Provision exact first-party callback URIs. This runs once per isolate before serving requests. */
const provisioned = new WeakSet<Env>();
export async function provisionClients(env: Env): Promise<void> {
  if (provisioned.has(env)) return;
  const db = drizzle(env.DB, { schema });
  const clients = JSON.parse(env.OIDC_CLIENTS) as Record<string, string>;
  if (Object.keys(clients).length === 0) throw new Error('At least one OIDC client is required');
  await db
    .update(schema.oauthClient)
    .set({ disabled: true })
    .where(notInArray(schema.oauthClient.clientId, Object.keys(clients)));
  // One resource per service API. A client names the one it wants (`resource`), and the token is bound to it. An
  // audience that is not provisioned rejects every authorization request for it with `invalid_target`.
  const resources = [
    { id: 'be-music-api', key: 'api', identifier: env.API_AUDIENCE, name: 'Be-Music API' },
    ...(env.REGISTRY_API_AUDIENCE
      ? [
          {
            id: 'be-music-registry-api',
            key: 'registry-api',
            identifier: env.REGISTRY_API_AUDIENCE,
            name: 'Be-Music Registry API',
          },
        ]
      : []),
  ];
  // Write every column on each deployment, not only on an empty database: a value an earlier version left would refuse
  // what the services now ask for. The IDs stay the same, so a changed audience (the Leaderboard became the
  // Scoreboard) moves its row instead of adding one.
  for (const { id, identifier, name } of resources) {
    const value = { id, identifier, name, allowedScopes: [...SIGN_IN_SCOPES], accessTokenTtl: 900 };
    await db
      .insert(schema.oauthResource)
      .values(value)
      .onConflictDoUpdate({ target: schema.oauthResource.id, set: value });
  }
  for (const [clientId, origin] of Object.entries(clients)) {
    if (new URL(origin).origin !== origin || !origin.startsWith('https://'))
      throw new Error('Invalid OIDC client origin');
    const value = {
      id: clientId,
      clientId,
      disabled: false,
      name: clientId,
      redirectUris: [`${origin}/api/auth/callback`],
      tokenEndpointAuthMethod: 'none',
      applicationType: 'web',
      grantTypes: ['authorization_code'],
      responseTypes: ['code'],
      scopes: [...SIGN_IN_SCOPES],
      requirePKCE: true,
      skipConsent: true,
      subjectType: 'public',
    };
    await db
      .insert(schema.oauthClient)
      .values(value)
      .onConflictDoUpdate({ target: schema.oauthClient.clientId, set: value });
    for (const resource of resources) {
      const link = { id: `${clientId}-${resource.key}`, clientId, resourceId: resource.identifier };
      await db
        .insert(schema.oauthClientResource)
        .values(link)
        .onConflictDoUpdate({ target: schema.oauthClientResource.id, set: link });
    }
  }
  provisioned.add(env);
}
