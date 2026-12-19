// The courses random course bars drew this session: each is listed, fixed, in the folder of the bar it was drawn from.

import type { BrowseSnapshot, LibraryCourse, LibraryFolder } from '@be-music/player-scene-model';
import { withKeptCourses } from './library-folders.ts';

/** How many draws are listed at most; the oldest goes first. */
const DRAWN_COURSES_LIMIT = 100;

export class DrawnCourses {
  private readonly kept: { folderLabel: string; course: LibraryCourse }[] = [];
  private nextId = 0;

  /**
   * Names a draw now. `remember` keeps it, once the decide screen (or direct play) has loaded, and calls `list` to list
   * it; a draw from no known folder is not kept.
   */
  public prepare(
    drawn: LibraryCourse,
    options: {
      readonly folders: readonly LibraryFolder[] | undefined;
      readonly navigation: BrowseSnapshot | undefined;
      readonly at: Date;
      readonly list: (replacedIds: ReadonlySet<string>) => void;
    },
  ): { course: LibraryCourse; remember: () => void } {
    const { folders, navigation, at, list } = options;
    const folderLabel =
      navigation?.folderPath.at(-1) ??
      folders?.find((folder) => folder.courses?.some((course) => course.id === drawn.id))?.label;
    const pad = (value: number): string => String(value).padStart(2, '0');
    const suffix = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}_${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
    const { random: _random, ...fixed } = drawn;
    let id: string;
    do {
      id = `be-music:drawn-random:${++this.nextId}`;
    } while (folders?.some((folder) => folder.courses?.some((entry) => entry.id === id)));
    const course: LibraryCourse = {
      ...fixed,
      id,
      definition: { ...drawn.definition, name: `${drawn.definition.name} ${suffix}`, release: false },
    };
    let remembered = false;
    return {
      course,
      remember: () => {
        if (remembered || folderLabel === undefined) return;
        remembered = true;
        const replacedIds = this.ids();
        this.kept.push({ folderLabel, course });
        if (this.kept.length > DRAWN_COURSES_LIMIT) this.kept.shift();
        list(replacedIds);
      },
    };
  }

  /** `folders` with the draws kept, in place of those `replacedIds` names; fixed bars keep their order. */
  public listIn(
    folders: readonly LibraryFolder[] | undefined,
    replacedIds: ReadonlySet<string> = this.ids(),
  ): LibraryFolder[] | undefined {
    // A table's folder may sit in the Registry folder: its courses are found wherever it is.
    return folders?.map((folder) => withKeptCourses(folder, this.kept, replacedIds));
  }

  private ids(): Set<string> {
    return new Set(this.kept.map((entry) => entry.course.id));
  }
}
