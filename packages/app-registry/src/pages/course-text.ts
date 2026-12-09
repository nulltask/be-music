import type { Locale } from '@be-music/service-web-theme';

/** The text of the Course pages (docs/registry-spec.md section 3.7). */
const TEXT = {
  en: {
    courses: 'Courses',
    coursesLead:
      'Courses and dan certifications play charts in order. They name charts by hash, including charts published elsewhere; each publication is a fixed revision with the course fingerprint the Scoreboard ranks.',
    newCourse: 'New Course',
    none: 'No Courses yet.',
    back: 'All Courses',
    kind: 'Kind',
    kinds: { grade: 'Dan certification', expert: 'Expert', nonstop: 'Nonstop' } as Record<
      'grade' | 'expert' | 'nonstop',
      string
    >,
    name: 'Name',
    stages: 'Stages',
    stagesLead:
      'One stage per line: its MD5 or SHA-256 (or both), then its title. LR2 reads MD5 only; a chart is found by hash in the Registry or the Scoreboard when the Course is published.',
    stageFiles: 'Add stages from chart files',
    stageFilesLead:
      'For charts the Registry does not host: pick their chart files and each becomes a stage, named by its MD5 and SHA-256. Only the hashes and the chart fingerprint are kept; the files are not stored or shared.',
    constraints: 'Constraints',
    constraintsLead:
      'A dan certification needs a lane option (grade, grade_mirror or grade_random); only one per group counts. Saving with another kind drops the lane options, and saving a dan certification without one adds grade.',
    trophies: 'Trophies',
    trophiesLead: 'One per line: name, then the highest miss rate and the lowest score rate in percent (Gold 5 80).',
    keyMode: 'Keys',
    publishLead: (revision: number) =>
      `Publishing makes this revision ${revision}. A revision never changes; changing charts or constraints changes the course fingerprint.`,
    published: (revision: number) => `Revision ${revision} is published.`,
    issues: 'The Course was not published:',
    stage: 'Stage',
    title: 'Title',
    hashes: 'Hashes',
    chartFingerprint: 'Chart fingerprint',
    courseFingerprint: 'Course fingerprint',
    courseId: 'Course ID (for difficulty tables)',
    exports: 'Export',
    revision: (revision: number) => `Revision ${revision}`,
  },
  ja: {
    courses: 'コース',
    coursesLead:
      'コースと段位認定は、譜面を順にプレイします。譜面はハッシュで指定し、ほかの場所で公開されている譜面も含められます。公開するたびに固定のリビジョンになり、Scoreboard がランキングに使うコース fingerprint が付きます。',
    newCourse: '新しいコース',
    none: 'コースはまだありません。',
    back: 'コースの一覧',
    kind: '種類',
    kinds: { grade: '段位認定', expert: 'エキスパート', nonstop: 'ノンストップ' } as Record<
      'grade' | 'expert' | 'nonstop',
      string
    >,
    name: '名前',
    stages: 'ステージ',
    stagesLead:
      '1 行に 1 ステージずつ、MD5 か SHA-256（両方でも可）、続けてタイトルを書きます。LR2 は MD5 しか読みません。譜面は公開するときに、Registry か Scoreboard からハッシュで探します。',
    stageFiles: '譜面ファイルからステージを追加',
    stageFilesLead:
      'Registry にない譜面のためのものです。譜面ファイルを選ぶと、それぞれ MD5 と SHA-256 を書いたステージになります。記録するのはハッシュと譜面 fingerprint だけで、ファイルは保存も配布もしません。',
    constraints: '制約',
    constraintsLead:
      '段位認定にはレーンオプション（grade、grade_mirror、grade_random）が必要です。同じグループの制約は 1 つしか効きません。段位認定以外の種類で保存するとレーンオプションは外れ、段位認定にレーンオプションがなければ grade を付けて保存します。',
    trophies: 'トロフィー',
    trophiesLead: '1 行に 1 つずつ、名前、最大ミス率、最低スコア率（%）の順に書きます（例: Gold 5 80）。',
    keyMode: 'キー数',
    publishLead: (revision: number) =>
      `公開すると、これがリビジョン ${revision} になります。リビジョンは変わりません。譜面や制約を変えると、コース fingerprint も変わります。`,
    published: (revision: number) => `リビジョン ${revision} を公開中です。`,
    issues: 'コースを公開できませんでした:',
    stage: 'ステージ',
    title: 'タイトル',
    hashes: 'ハッシュ',
    chartFingerprint: '譜面 fingerprint',
    courseFingerprint: 'コース fingerprint',
    courseId: 'コース ID（難易度表で使います）',
    exports: 'エクスポート',
    revision: (revision: number) => `リビジョン ${revision}`,
  },
} as const;

export type CourseText = (typeof TEXT)[Locale];

export const courseText = (locale: Locale): CourseText => TEXT[locale];
