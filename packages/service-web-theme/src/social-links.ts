import {
  si500px,
  siAboutdotme,
  siAmeba,
  siAnilist,
  siApplemusic,
  siApplepodcasts,
  siArtstation,
  siAudiomack,
  siBandcamp,
  siBeatport,
  siBehance,
  siBereal,
  siBilibili,
  siBlogger,
  siBluesky,
  siBookmeter,
  siBuymeacoffee,
  siCarrd,
  siClubhouse,
  siCodeberg,
  siDailymotion,
  siDeezer,
  siDevdotto,
  siDeviantart,
  siDiscogs,
  siDiscord,
  siDouban,
  siDribbble,
  siFacebook,
  siFlickr,
  siGamejolt,
  siGenius,
  siGithub,
  siGitlab,
  siGoodreads,
  siGravatar,
  siGumroad,
  siHatenabookmark,
  siInstagram,
  siItchdotio,
  siKakaotalk,
  siKeybase,
  siKick,
  siKofi,
  siKuaishou,
  siLastdotfm,
  siLetterboxd,
  siLine,
  siLinktree,
  siMastodon,
  siMatrix,
  siMedium,
  siMisskey,
  siMixcloud,
  siModrinth,
  siMyanimelist,
  siMyspace,
  siNaver,
  siNeteasecloudmusic,
  siNewgrounds,
  siNiconico,
  siNote,
  siOdnoklassniki,
  siOsu,
  siPatreon,
  siPinterest,
  siPixelfed,
  siPixiv,
  siPlurk,
  siQiita,
  siReddit,
  siRoblox,
  siRumble,
  siSinaweibo,
  siSketchfab,
  siSnapchat,
  siSoundcloud,
  siSpotify,
  siSteam,
  siStrava,
  siSubstack,
  siTelegram,
  siThreads,
  siTidal,
  siTiktok,
  siTrakt,
  siTumblr,
  siTwitch,
  siVimeo,
  siVk,
  siVrchat,
  siVsco,
  siWantedly,
  siWhatsapp,
  siWordpress,
  siX,
  siXiaohongshu,
  siYoutube,
  siYoutubemusic,
  siZenn,
  siZhihu,
  type SimpleIcon,
} from 'simple-icons';

/** A service whose profile links are drawn as its logo. */
export interface SocialService {
  name: string;
  svg: string;
}

/**
 * The logo of each service and the domains its links live on. A domain covers its subdomains, where many services put
 * the user's name (`name.bandcamp.com`). Mastodon, Misskey and Pixelfed run on servers anyone can set up, so only
 * well-known ones are listed; a link to another server stays a plain link.
 */
const SERVICES: ReadonlyArray<readonly [icon: SimpleIcon, ...domains: string[]]> = [
  // Social networks and messaging
  [siX, 'x.com', 'twitter.com'],
  [siBluesky, 'bsky.app', 'bsky.social'],
  [siInstagram, 'instagram.com'],
  [siThreads, 'threads.com', 'threads.net'],
  [siFacebook, 'facebook.com', 'fb.com', 'fb.me'],
  [
    siMastodon,
    'mastodon.social',
    'mastodon.online',
    'mastodon.world',
    'mastodon.art',
    'mastodon.gamedev.place',
    'mas.to',
    'mstdn.jp',
    'mstdn.social',
    'pawoo.net',
    'fedibird.com',
    'fosstodon.org',
    'hachyderm.io',
  ],
  [siMisskey, 'misskey.io', 'misskey.design', 'misskey.art', 'misskey.dev', 'misskey.systems', 'nijimiss.moe'],
  [siPixelfed, 'pixelfed.social'],
  [siDiscord, 'discord.com', 'discord.gg'],
  [siLine, 'line.me', 'lin.ee'],
  [siTelegram, 't.me', 'telegram.me'],
  [siWhatsapp, 'whatsapp.com', 'wa.me'],
  [siMatrix, 'matrix.to'],
  [siKakaotalk, 'kakao.com'],
  [siSnapchat, 'snapchat.com'],
  [siBereal, 'bere.al', 'bereal.com'],
  [siReddit, 'reddit.com'],
  [siTumblr, 'tumblr.com'],
  [siPinterest, 'pinterest.com', 'pinterest.jp', 'pin.it'],
  [siPlurk, 'plurk.com'],
  [siClubhouse, 'clubhouse.com', 'joinclubhouse.com'],
  [siMyspace, 'myspace.com'],
  [siVk, 'vk.com', 'vk.ru'],
  [siOdnoklassniki, 'ok.ru'],
  [siSinaweibo, 'weibo.com', 'weibo.cn'],
  [siXiaohongshu, 'xiaohongshu.com', 'xhslink.com'],
  [siDouban, 'douban.com'],
  [siZhihu, 'zhihu.com'],
  [siNaver, 'naver.com', 'naver.me'],
  // Video and streaming
  [siYoutube, 'youtube.com', 'youtu.be'],
  [siTwitch, 'twitch.tv'],
  [siNiconico, 'nicovideo.jp', 'nico.ms'],
  [siTiktok, 'tiktok.com'],
  [siBilibili, 'bilibili.com', 'b23.tv'],
  [siKick, 'kick.com'],
  [siVimeo, 'vimeo.com'],
  [siDailymotion, 'dailymotion.com', 'dai.ly'],
  [siRumble, 'rumble.com'],
  [siKuaishou, 'kuaishou.com'],
  // Music
  [siSoundcloud, 'soundcloud.com'],
  [siBandcamp, 'bandcamp.com'],
  [siSpotify, 'spotify.com', 'spotify.link'],
  [siApplemusic, 'music.apple.com'],
  [siApplepodcasts, 'podcasts.apple.com'],
  [siYoutubemusic, 'music.youtube.com'],
  [siMixcloud, 'mixcloud.com'],
  [siAudiomack, 'audiomack.com'],
  [siBeatport, 'beatport.com'],
  [siDeezer, 'deezer.com'],
  [siTidal, 'tidal.com'],
  [siNeteasecloudmusic, 'music.163.com'],
  [siLastdotfm, 'last.fm'],
  [siDiscogs, 'discogs.com'],
  [siGenius, 'genius.com'],
  // Art, photos and design
  [siPixiv, 'pixiv.net', 'pixiv.me'],
  [siDeviantart, 'deviantart.com'],
  [siArtstation, 'artstation.com'],
  [siBehance, 'behance.net'],
  [siDribbble, 'dribbble.com'],
  [siSketchfab, 'sketchfab.com'],
  [siFlickr, 'flickr.com', 'flic.kr'],
  [si500px, '500px.com'],
  [siVsco, 'vsco.co'],
  // Games
  [siSteam, 'steamcommunity.com', 'steampowered.com'],
  [siOsu, 'osu.ppy.sh'],
  [siVrchat, 'vrchat.com'],
  [siRoblox, 'roblox.com'],
  [siItchdotio, 'itch.io'],
  [siGamejolt, 'gamejolt.com'],
  [siNewgrounds, 'newgrounds.com'],
  [siModrinth, 'modrinth.com'],
  // Writing and code
  [siNote, 'note.com'],
  [siAmeba, 'ameblo.jp', 'ameba.jp'],
  [siHatenabookmark, 'b.hatena.ne.jp'],
  [siMedium, 'medium.com'],
  [siSubstack, 'substack.com'],
  [siBlogger, 'blogspot.com'],
  [siWordpress, 'wordpress.com'],
  [siGithub, 'github.com'],
  [siGitlab, 'gitlab.com'],
  [siCodeberg, 'codeberg.org'],
  [siQiita, 'qiita.com'],
  [siZenn, 'zenn.dev'],
  [siDevdotto, 'dev.to'],
  [siWantedly, 'wantedly.com'],
  // Collections and activity
  [siAnilist, 'anilist.co'],
  [siMyanimelist, 'myanimelist.net'],
  [siBookmeter, 'bookmeter.com'],
  [siGoodreads, 'goodreads.com'],
  [siLetterboxd, 'letterboxd.com'],
  [siTrakt, 'trakt.tv'],
  [siStrava, 'strava.com'],
  // Support and link pages
  [siPatreon, 'patreon.com'],
  [siKofi, 'ko-fi.com'],
  [siBuymeacoffee, 'buymeacoffee.com'],
  [siGumroad, 'gumroad.com'],
  [siLinktree, 'linktr.ee'],
  [siCarrd, 'carrd.co'],
  [siAboutdotme, 'about.me'],
  [siGravatar, 'gravatar.com'],
  [siKeybase, 'keybase.io'],
];

const BY_DOMAIN = new Map<string, SocialService>(
  SERVICES.flatMap(([icon, ...domains]) => {
    const service = {
      name: icon.title,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="${icon.path}"/></svg>`,
    };
    return domains.map((domain) => [domain, service] as const);
  }),
);

/** The service a profile link belongs to, by the longest listed domain its host falls under. */
export function socialServiceOf(link: string): SocialService | undefined {
  for (let host = new URL(link).hostname; host.includes('.'); host = host.slice(host.indexOf('.') + 1)) {
    const service = BY_DOMAIN.get(host);
    if (service !== undefined) return service;
  }
  return undefined;
}

/** A profile link as a page shows it. */
export interface ProfileLink {
  href: string;
  /** The URL without its scheme. */
  text: string;
}

/** A profile link shown as a service's logo. */
export interface SocialLink extends ProfileLink {
  /** The link's tooltip and accessible name, since the logo alone does not say whose page it opens. */
  label: string;
  svg: string;
}

/** Splits HTTPS profile links into those shown as logos and those spelled out, each in the order entered. */
export function groupProfileLinks(links: readonly string[]): { social: SocialLink[]; others: ProfileLink[] } {
  const social: SocialLink[] = [];
  const others: ProfileLink[] = [];
  for (const href of links) {
    const text = href.replace(/^https:\/\//, '');
    const service = socialServiceOf(href);
    if (service === undefined) others.push({ href, text });
    else social.push({ href, text, label: `${service.name}: ${text}`, svg: service.svg });
  }
  return { social, others };
}
