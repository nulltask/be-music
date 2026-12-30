import type { Locale } from '@be-music/service-web-theme';

/** The text of the Package and public pages (docs/registry-spec.md sections 3.4 and 3.5). */
const TEXT = {
  en: {
    packages: 'Packages',
    packagesLead:
      'Create a Package that players can add to their library. Include your own releases or those you have permission to distribute. Each time you publish, you create a revision that cannot be edited.',
    newPackage: 'New Package',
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
        'Changes at once, and for the next revision too. Private keeps the Package to its members: it leaves the lists and its catalog stops answering until you make it public again.',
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
      `Publish these entries as Revision ${revision}. You cannot edit this revision after publication.`,
    published: (revision: number) => `Revision ${revision} is published.`,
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
    libraryLead:
      'Adding it to your library brings its new releases into Be-Music Play. Sign in there to keep your library on every device.',
    creatorExternalLead: 'Add a catalog URL to a compatible player to play tracks by this creator.',
    creatorTooltip: 'Add all tracks by this creator to your library',
    creatorAddLead:
      'Add this creator’s published tracks to your Be-Music Play library. New tracks appear automatically.',
    creatorAddedLead: 'New tracks by this creator appear in your library automatically.',
    addAll: 'Add all tracks to your library',
    added: 'In your library',
    addLead:
      'Add all tracks to your Be-Music Play library. New tracks appear automatically when the package is updated.',
    addedLead: 'New tracks in this package appear automatically in your Be-Music Play library.',
    playLead: 'You can play individual tracks without adding the package to your library.',
    externalPlayers: 'Use with other players',
    externalLead: 'Add a catalog URL to a compatible player to use this package.',
    nativeCatalog: 'Be-Music catalog (JSON)',
    copyURL: 'Copy URL',
    manualURL: 'The URL is selected. Use your device’s Copy command.',
    openCatalog: (name: string) => `Open ${name} in a new tab`,
    bemuse: 'Bemuse music server',
    artist: 'Artist',
    team: 'Team',
    package: 'Package',
    track: 'Track',
    publisher: 'Creator',
    trackArtist: 'Artist',
    revision: (revision: number) => `Revision ${revision}`,
    nothingListed: 'Nothing is published here yet.',
    grants: 'Packages',
    grantPublic: 'Let any public Package list this release',
    grantedPublic: 'Any public Package may list this release.',
    revokePublic: 'Stop letting public Packages list it',
  },
  ja: {
    packages: 'パッケージ',
    packagesLead:
      '公開済みのリリースを集めて、プレイヤーがライブラリに追加できる一覧を作ります。載せられるのは自分のリリースと、配布者が許可したリリースです。公開するたびに新しいリビジョンが作成され、公開後はその内容を変更できません。',
    newPackage: '新しいパッケージ',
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
        'すぐに切り替わり、次のリビジョンにも引き継がれます。非公開にするとメンバーだけが見られます。公開に戻すまで一覧から外れ、カタログも配信しません。',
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
      `現在の一覧をリビジョン ${revision} として公開します。公開後はこのリビジョンを変更できません。`,
    published: (revision: number) => `リビジョン ${revision} を公開中です。`,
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
    libraryLead:
      'ライブラリに追加すると、新しいリリースが Be-Music Play に届きます。Be-Music Play でログインすると、どの端末でも同じライブラリを使えます。',
    creatorExternalLead: '対応するプレイヤーにカタログのURLを登録して、このクリエイターの楽曲を利用できます。',
    creatorTooltip: 'このクリエイターの楽曲をまとめて追加',
    creatorAddLead: '公開中の楽曲を Be-Music Play のライブラリに追加します。新しい楽曲も自動で反映されます。',
    creatorAddedLead: '新しい楽曲が公開されると、ライブラリに自動で反映されます。',
    addAll: 'まとめてライブラリに追加',
    added: 'ライブラリに追加済み',
    addLead: '収録曲を Be-Music Play のライブラリに追加します。新しい曲が追加されると、自動で反映されます。',
    addedLead: '新しい曲が追加されると、Be-Music Play のライブラリに自動で反映されます。',
    playLead: 'パッケージをライブラリに追加しなくても、1曲ずつ遊べます。',
    externalPlayers: '外部プレイヤーとの連携',
    externalLead: '対応するプレイヤーにカタログのURLを登録して、このパッケージを利用できます。',
    nativeCatalog: 'Be-Music カタログ（JSON）',
    copyURL: 'URLをコピー',
    manualURL: 'URLを選択しました。端末のコピー機能でコピーしてください。',
    openCatalog: (name: string) => `${name}を新しいタブで開く`,
    bemuse: 'Bemuse music server',
    artist: 'アーティスト',
    team: 'チーム',
    package: 'パッケージ',
    track: '曲',
    publisher: 'クリエイター',
    trackArtist: 'アーティスト',
    revision: (revision: number) => `リビジョン ${revision}`,
    nothingListed: 'まだ何も公開されていません。',
    grants: 'パッケージ',
    grantPublic: 'すべての公開パッケージにこのリリースを載せることを許可する',
    grantedPublic: 'すべての公開パッケージがこのリリースを載せられます。',
    revokePublic: '公開パッケージへの許可をやめる',
  },
} as const;

export type PackageText = (typeof TEXT)[Locale];

export const packageText = (locale: Locale): PackageText => TEXT[locale];
