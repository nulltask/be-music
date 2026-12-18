import type { Locale } from '@be-music/service-web-theme';

/** The text of the Package and public pages (docs/registry-spec.md sections 3.4 and 3.5). */
const TEXT = {
  en: {
    packages: 'Packages',
    packagesLead:
      'Create a Package that players can follow. Include your own releases or those you have permission to distribute. Each time you publish, you create an Edition that cannot be edited.',
    newPackage: 'New Package',
    slug: 'Slug (in its URL)',
    slugHint: 'Use 3–40 lowercase letters, digits or hyphens. Avoid consecutive hyphens. Leave blank to use the ID.',
    title: 'Title',
    description: 'Description',
    owner: 'Owner',
    create: 'Create',
    none: 'No Packages yet.',
    visibility: 'Visibility',
    visibilities: { public: 'Public', unlisted: 'Unlisted (link only)', private: 'Private' } as Record<
      'public' | 'unlisted' | 'private',
      string
    >,
    /** The visibility as a list row names it. */
    visibilityShort: { public: 'Public', unlisted: 'Unlisted', private: 'Private' } as Record<
      'public' | 'unlisted' | 'private',
      string
    >,
    changeVisibility: 'Change visibility',
    visibilityNote: {
      package:
        'Changes at once, and for the next Edition too. Private keeps the Package to its members: it leaves the lists and its catalog stops answering until you make it public again.',
      course:
        'Changes at once, and for the next revision too. Private keeps the Course to its members: it leaves the lists and its page and exports stop answering. Difficulty tables published before keep their copy of it.',
      table:
        'Changes at once, and for the next revision too. Private keeps the table to its members: it leaves the lists and its URL stops answering until you make it public again.',
    },
    states: { draft: 'Draft', published: 'Published', yanked: 'Taken down' } as Record<
      'draft' | 'published' | 'yanked',
      string
    >,
    details: 'Details',
    save: 'Save',
    entries: 'Entries',
    entriesLead:
      'Releases appear in the order shown. When you publish a BMS uploaded here, it goes to the end of the list. New releases of the same track never replace existing entries automatically.',
    noEntries: 'No entries yet. Upload a BMS above to add the first.',
    preview: 'Preview',
    previewLead:
      'Preview the current entries in Be-Music Play before publishing. Each time you open this page, you get a new link that anyone can use for one hour.',
    previewTitle: (title: string) => `${title} — Be-Music Play preview of the draft`,
    position: '#',
    release: 'Release',
    charts: (count: number | null) => (count === null ? 'All charts' : `${count} selected`),
    drag: 'Drag to reorder',
    up: 'Up',
    down: 'Down',
    remove: 'Remove',
    add: 'Add',
    addOwn: 'Your release',
    addById: 'or search by title or artist, or give a release ID',
    noSuggestions: 'No public release matches.',
    addRegistered: 'Add a BMS that is already registered',
    addRegisteredLead:
      'Choose one of your releases, or find one by its title or artist. Another Creator’s release needs its distributor’s permission.',
    unavailable: 'Unavailable',
    uploads: 'Upload BMS',
    uploadsLead:
      'Upload one BMS at a time. The Registry registers each BMS under this Package’s Creator, scans the charts and prepares them for distribution. When you publish a release, it goes to the end of the list. Private releases are excluded, as are unlisted releases in public Packages. For someone else’s work, specify which rights they granted you on the registration page.',
    uploadsInProgress: 'Registrations in progress',
    untitled: 'Untitled',
    publish: 'Publish',
    publishLead: (revision: number) =>
      `Publish these entries as Edition ${revision}. You cannot edit this Edition after publication.`,
    published: (revision: number) => `Edition ${revision} is published.`,
    publishedNever: 'Not published yet.',
    takeDown: 'Take down',
    takeDownDialog: {
      open: 'Take down…',
      warning: {
        package: 'Taking down stops publishing this Package. The releases in it stay published.',
        course: 'Taking down stops publishing this course.',
        table: 'Taking down stops publishing this difficulty table.',
      } as Record<'package' | 'course' | 'table', string>,
      confirm: 'I want to take it down.',
      submit: 'Take it down',
    },
    publicPage: 'Public page',
    saved: 'Saved.',
    stale: 'The Package changed since you opened it. Check it and try again.',
    follow: 'Add to Be-Music Play',
    followLead:
      'Following adds new releases to your library in Be-Music Play. Sign in there to keep it on every device.',
    chartStats: 'Chart statistics',
    catalog: 'Catalog (JSON)',
    bemuse: 'Bemuse music server',
    artist: 'Artist',
    team: 'Team',
    package: 'Package',
    track: 'Track',
    publisher: 'Creator',
    trackArtist: 'Artist',
    edition: (revision: number) => `Edition ${revision}`,
    nothingListed: 'Nothing is published here yet.',
    grants: 'Packages',
    grantPublic: 'Let any public Package list this release',
    grantedPublic: 'Any public Package may list this release.',
    revokePublic: 'Stop letting public Packages list it',
  },
  ja: {
    packages: 'パッケージ',
    packagesLead:
      '公開済みのリリースを集めて、プレイヤーがフォローできる一覧を作ります。載せられるのは自分のリリースと、配布者が許可したリリースです。公開するたびに新しい Edition ができ、公開後はその内容を変更できません。',
    newPackage: '新しいパッケージ',
    slug: 'スラッグ（URL に使います）',
    slugHint: '任意です。英小文字、数字、ハイフンで 3〜40 文字。ハイフンは続けられません。空欄なら ID を使います。',
    title: 'タイトル',
    description: '説明',
    owner: '所有者',
    create: '作成',
    none: 'パッケージはまだありません。',
    visibility: '公開範囲',
    visibilities: { public: '公開', unlisted: '限定公開（リンクを知っている人のみ）', private: '非公開' } as Record<
      'public' | 'unlisted' | 'private',
      string
    >,
    visibilityShort: { public: '公開', unlisted: '限定公開', private: '非公開' } as Record<
      'public' | 'unlisted' | 'private',
      string
    >,
    changeVisibility: '公開範囲を変更',
    visibilityNote: {
      package:
        'すぐに切り替わり、次のエディションにも引き継がれます。非公開にするとメンバーだけが見られます。公開に戻すまで一覧から外れ、カタログも配信しません。',
      course:
        'すぐに切り替わり、次のリビジョンにも引き継がれます。非公開にするとメンバーだけが見られます。一覧から外れ、ページとエクスポートも開けなくなります。公開済みの難易度表は、取り込んだコースをそのまま持ち続けます。',
      table:
        'すぐに切り替わり、次のリビジョンにも引き継がれます。非公開にするとメンバーだけが見られます。公開に戻すまで一覧から外れ、URL も応答しません。',
    },
    states: { draft: '下書き', published: '公開中', yanked: '取り下げ済み' } as Record<
      'draft' | 'published' | 'yanked',
      string
    >,
    details: '基本情報',
    save: '保存',
    entries: 'エントリー',
    entriesLead:
      'このパッケージに収録するリリースを順番に並べます。ここでアップロードした BMS は、リリースを公開すると最後に加わります。同じ楽曲の新しいリリースが出ても、収録済みのリリースは自動では切り替わりません。',
    noEntries: 'エントリーはまだありません。上で BMS をアップロードして追加してください。',
    preview: 'プレビュー',
    previewLead:
      '公開する前に、いまのエントリーを Be-Music Play で再生します。ページを開くたびに 1 時間有効なリンクを作り、リンクを知っていれば誰でも開けます。',
    previewTitle: (title: string) => `${title} — 下書きの Be-Music Play でのプレビュー`,
    position: '#',
    release: 'release',
    charts: (count: number | null) => (count === null ? 'すべての譜面' : `${count} 譜面を選択`),
    drag: 'ドラッグして並べ替え',
    up: '上へ',
    down: '下へ',
    remove: '外す',
    add: '追加',
    addOwn: '自分のリリース',
    addById: 'または、タイトル・アーティスト名で検索するかリリース ID を指定',
    noSuggestions: '一致する公開中のリリースはありません。',
    addRegistered: '登録済みの BMS を追加',
    addRegisteredLead:
      '自分のリリースを選ぶか、タイトルやアーティスト名で探します。ほかのクリエイターのリリースには、配布者の許可が必要です。',
    unavailable: '利用不可',
    uploads: 'BMS をアップロード',
    uploadsLead:
      'BMS を 1 作品ずつアップロードします。アップロードするたびに、このパッケージを持つクリエイターの登録として始まります。Registry が譜面を読み取って配信準備を行い、公開するとリリースがエントリーの最後に加わります。非公開のリリースは追加されません。公開パッケージには限定公開のリリースも追加されません。ほかの人の作品を登録する場合は、登録ページで許諾を受けた権利を選んでください。',
    uploadsInProgress: '進行中の登録',
    untitled: '無題',
    publish: '公開',
    publishLead: (revision: number) =>
      `現在の一覧を Edition ${revision} として公開します。公開後はこの Edition を変更できません。`,
    published: (revision: number) => `Edition ${revision} を公開中です。`,
    publishedNever: 'まだ公開していません。',
    takeDown: '取り下げ',
    takeDownDialog: {
      open: '取り下げる…',
      warning: {
        package: '取り下げると、このパッケージの公開をやめます。収録しているリリースの公開はそのままです。',
        course: '取り下げると、このコースの公開をやめます。',
        table: '取り下げると、この難易度表の公開をやめます。',
      },
      confirm: '取り下げることを確認しました',
      submit: '取り下げる',
    },
    publicPage: '公開ページ',
    saved: '保存しました。',
    stale: '開いたあとでパッケージが変わりました。確かめてから、もう一度試してください。',
    follow: 'Be-Music Play に追加',
    followLead:
      'フォローすると、新しいリリースが Be-Music Play のライブラリーに加わります。Be-Music Play でログインすると、どの端末でも同じ一覧を使えます。',
    chartStats: '譜面統計',
    catalog: 'カタログ（JSON）',
    bemuse: 'Bemuse music server',
    artist: 'アーティスト',
    team: 'チーム',
    package: 'パッケージ',
    track: '曲',
    publisher: 'クリエイター',
    trackArtist: 'アーティスト',
    edition: (revision: number) => `Edition ${revision}`,
    nothingListed: 'まだ何も公開されていません。',
    grants: 'パッケージ',
    grantPublic: 'すべての公開パッケージにこのリリースを載せることを許可する',
    grantedPublic: 'すべての公開パッケージがこのリリースを載せられます。',
    revokePublic: '公開パッケージへの許可をやめる',
  },
} as const;

export type PackageText = (typeof TEXT)[Locale];

export const packageText = (locale: Locale): PackageText => TEXT[locale];
