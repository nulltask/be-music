import { describe, expect, it } from 'vite-plus/test';
import {
  PREVIEW_ACCESS_GROUP_NAME,
  previewAccessApplication,
  previewAccessGroupId,
  previewAccessHosts,
  previewAccessPolicy,
  previewIdentityProviderIds,
  previewContentAccessApplication,
  previewContentAccessHost,
  previewContentAccessPolicy,
  previewPlayEmbedAccessApplication,
  previewPlayEmbedAccessPaths,
  previewRegistryAccessApplication,
  previewRegistryAccessPaths,
  previewScoreboardAccessApplication,
  previewScoreboardAccessPath,
} from './access.ts';

describe('preview Access configuration', () => {
  it('allows only the people in the rule group, however the application lets them sign in', () => {
    const policy = previewAccessPolicy('group-id');
    expect(policy.decision).toBe('allow');
    expect(policy.include).toEqual([{ group: { id: 'group-id' } }]);
    expect(policy.require).toEqual([]);
  });

  it('keeps an allowed person signed in for a month', () => {
    const app = previewAccessApplication('preview.example.com', 'policy', ['github-id', 'pin-id']);
    expect(previewAccessPolicy('group-id').session_duration).toBe('730h');
    expect(app.session_duration).toBe('730h');
  });

  it('finds the rule group of the allowed people by name, and needs it to exist', () => {
    const other = { id: 'other-id', name: 'Someone else' };
    const testers = { id: 'group-id', name: PREVIEW_ACCESS_GROUP_NAME };
    expect(previewAccessGroupId([other, testers])).toBe('group-id');
    expect(() => previewAccessGroupId([other])).toThrow('Add a rule group named "Be-Music preview testers"');
  });

  it('signs in with GitHub or a code sent by email, and needs both to be set up', () => {
    const github = { id: 'github-id', type: 'github' };
    const pin = { id: 'pin-id', type: 'onetimepin' };
    const google = { id: 'google-id', type: 'google' };
    expect(previewIdentityProviderIds([google, pin, github])).toEqual(['github-id', 'pin-id']);
    expect(() => previewIdentityProviderIds([github])).toThrow('Add One-time PIN');
    expect(() => previewIdentityProviderIds([pin])).toThrow('Add GitHub');
  });

  it('covers the apex and every subdomain of the preview site', () => {
    const app = previewAccessApplication('preview.example.com', 'policy', ['github-id', 'pin-id']);
    expect(previewAccessHosts('preview.example.com')).toEqual(['preview.example.com', '*.preview.example.com']);
    expect(app.domain).toBe('preview.example.com');
    expect(app.destinations.map((destination) => destination.uri)).toEqual(previewAccessHosts('preview.example.com'));
    expect(app.allowed_idps).toEqual(['github-id', 'pin-id']);
    expect(app.auto_redirect_to_identity).toBe(false);
    expect(app.policies).toEqual([{ id: 'policy', precedence: 1 }]);
  });
});

describe('preview user content Access configuration', () => {
  it('names the content host only when the preview application covers it', () => {
    const site = 'preview.example.com';
    expect(previewContentAccessHost(site, 'usercontent.preview.example.com')).toBe('usercontent.preview.example.com');
    expect(previewContentAccessHost(site, 'preview.files.example')).toBeUndefined();
    expect(previewContentAccessHost(site, 'notpreview.example.com')).toBeUndefined();
    expect(previewContentAccessHost(site, undefined)).toBeUndefined();
  });

  it('lets everyone through on that host alone', () => {
    const policy = previewContentAccessPolicy();
    expect(policy.decision).toBe('bypass');
    expect(policy.include).toEqual([{ everyone: {} }]);
    const app = previewContentAccessApplication('usercontent.preview.example.com', 'policy');
    expect(app.domain).toBe('usercontent.preview.example.com');
    expect(app.destinations).toEqual([{ type: 'public', uri: 'usercontent.preview.example.com' }]);
    expect(app.policies).toEqual([{ id: 'policy', precedence: 1 }]);
  });

  it('opens only the paths of the Registry that players read', () => {
    const host = 'registry.preview.example.com';
    const paths = [`${host}/v0/*`, `${host}/preview/*`, `${host}/bemuse/*`, `${host}/tables/*`];
    expect(previewRegistryAccessPaths(host)).toEqual(paths);
    const app = previewRegistryAccessApplication(host, 'policy');
    expect(app.domain).toBe(`${host}/v0/*`);
    expect(app.destinations).toEqual(paths.map((uri) => ({ type: 'public', uri })));
    expect(app.destinations.some((destination) => destination.uri === host)).toBe(false);
    expect(app.policies).toEqual([{ id: 'policy', precedence: 1 }]);
  });

  it('opens only the Scoreboard summary the Dashboard reads across origins', () => {
    const host = 'scoreboard.preview.example.com';
    expect(previewScoreboardAccessPath(host)).toBe(`${host}/api/v0/me/summary`);
    const app = previewScoreboardAccessApplication(host, 'policy');
    expect(app.domain).toBe(`${host}/api/v0/me/summary`);
    expect(app.destinations).toEqual([{ type: 'public', uri: `${host}/api/v0/me/summary` }]);
    expect(app.policies).toEqual([{ id: 'policy', precedence: 1 }]);
  });

  it("opens only the paths the Player's embed loads inside another page", () => {
    const host = 'play.preview.example.com';
    const paths = [`${host}/embed/*`, `${host}/assets/*`, `${host}/ffmpeg-core/*`, `${host}/favicon.svg`];
    expect(previewPlayEmbedAccessPaths(host)).toEqual(paths);
    const app = previewPlayEmbedAccessApplication(host, 'policy');
    expect(app.domain).toBe(`${host}/embed/*`);
    expect(app.destinations).toEqual(paths.map((uri) => ({ type: 'public', uri })));
    expect(app.destinations.some((destination) => destination.uri === host || destination.uri === `${host}/*`)).toBe(
      false,
    );
    expect(app.policies).toEqual([{ id: 'policy', precedence: 1 }]);
  });
});
