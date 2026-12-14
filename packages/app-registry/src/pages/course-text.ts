import type { Locale } from '@be-music/service-web-theme';

/** The text of the Course pages (docs/registry-spec.md section 3.7). */
const TEXT = {
  en: {
    courses: 'Courses',
    coursesLead:
      'In courses and dan certifications, players play charts in sequence. Identify each chart by its hash, even if it’s hosted elsewhere. Each published revision has a course fingerprint that the Scoreboard uses for rankings.',
    newCourse: 'New Course',
    none: 'No Courses yet.',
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
      `Publish this course as revision ${revision}. Published revisions cannot be edited. Changing charts or constraints changes the course fingerprint.`,
    published: (revision: number) => `Revision ${revision} is published.`,
    issues: 'The Course was not published:',
    stage: 'Stage',
    title: 'Title',
    hashes: 'Hashes',
    chartFingerprint: 'Chart fingerprint',
    courseFingerprint: 'Course fingerprint',
    courseId: 'Course ID (for difficulty tables)',
    ranking: 'Ranking on the Scoreboard',
    rankingLR2Placement: 'Ranking under LR2 placement',
    exports: 'Export',
    revision: (revision: number) => `Revision ${revision}`,
  },
  ja: {
    courses: 'コース',
    coursesLead:
      'コースと段位認定は、譜面を順にプレイします。譜面はハッシュで指定し、ほかの場所で公開されている譜面も含められます。公開するたびに新しいリビジョンができます。Scoreboard ではコースのフィンガープリントでランキングを区別します。',
    newCourse: '新しいコース',
    none: 'コースはまだありません。',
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
      'Registry にない譜面は、ファイルを選ぶと 1 譜面ずつステージに追加できます。各ステージには MD5 と SHA-256 が入ります。記録するのはハッシュと譜面のフィンガープリント だけで、ファイルは保存も配布もしません。',
    constraints: '制約',
    constraintsLead:
      '段位認定にはレーンオプション（grade、grade_mirror、grade_random）が必要です。同じグループの制約は 1 つだけ適用されます。段位認定以外の種類で保存するとレーンオプションは外れ、段位認定にレーンオプションがなければ grade を付けて保存します。',
    trophies: 'トロフィー',
    trophiesLead: '1 行に 1 つずつ、名前、最大ミス率、最低スコア率（%）の順に書きます（例: Gold 5 80）。',
    keyMode: 'キー数',
    publishLead: (revision: number) =>
      `このコースをリビジョン ${revision} として公開します。公開後はこのリビジョンを変更できません。譜面や制約を変えると、コースのフィンガープリントも変わります。`,
    published: (revision: number) => `リビジョン ${revision} を公開中です。`,
    issues: 'コースを公開できませんでした:',
    stage: 'ステージ',
    title: 'タイトル',
    hashes: 'ハッシュ',
    chartFingerprint: '譜面のフィンガープリント',
    courseFingerprint: 'コース fingerprint',
    courseId: 'コース ID（難易度表で使います）',
    ranking: 'Scoreboard のランキング',
    rankingLR2Placement: 'LR2 配置でのランキング',
    exports: 'エクスポート',
    revision: (revision: number) => `リビジョン ${revision}`,
  },
} as const;

export type CourseText = (typeof TEXT)[Locale];

export const courseText = (locale: Locale): CourseText => TEXT[locale];
