import * as lr2SkinAPI from '@be-music/skin-lr2';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';
import { registerLR2SkinStateExportsCases } from './state-exports-cases.ts';

const BENCH_LR2_SKIN_BYTES = new Uint8Array([
  35, 73, 78, 70, 79, 82, 77, 65, 84, 73, 79, 78, 44, 98, 101, 110, 99, 104, 10,
]);
const BENCH_LR2_INFORMATION_BYTES = new TextEncoder().encode('#INFORMATION,0,bench,author,thumb.bmp,\n');
const BENCH_LR2_SKIN_FILE = makeBenchFile('LR2files/Theme/LR2/Play/play_7.lr2skin', BENCH_LR2_SKIN_BYTES);
const BENCH_LR2_THEME_SELECT_FILE = makeBenchFile('LR2files/Theme/LR2/Select/select.lr2skin', BENCH_LR2_SKIN_BYTES);
const BENCH_SELECT_BGM_FILE = makeBenchFile('LR2files/BGM/LR2/select.wav', 'RIFF');
const BENCH_SYSTEM_SOUND_FILE = makeBenchFile('LR2files/Sound/lr2/scratch.wav', 'RIFF');
const BENCH_DXA_FILE_SIZE = 65_536;
const BENCH_DXA = makeDxa('sheet.tga', BENCH_DXA_FILE_SIZE);
const BENCH_DXA_FILE = lr2SkinAPI.openDxaArchive(BENCH_DXA)!.files[0]!;
/** A small sheet, so the cases time the pixels rather than the header. */
const BENCH_SHEET_SIZE = 256;
const BENCH_SHEET_PIXELS = Uint8Array.from({ length: BENCH_SHEET_SIZE ** 2 * 4 }, (_, index) => index * 7);
const BENCH_TGA = Uint8Array.from([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 32, 40, ...BENCH_SHEET_PIXELS]);
const BENCH_DDS = makeBGRA32DDS(BENCH_SHEET_SIZE, BENCH_SHEET_SIZE, BENCH_SHEET_PIXELS);
const BENCH_FONT_SOURCE = ['#S 22', '#M 1', '#T 0 font.png', '#R 65 0 0 0 10 22', ''].join('\n');
const BENCH_SKIN = makeLR2Skin();
const BENCH_CONDITIONAL_SKIN = lr2SkinAPI.loadLR2SkinFromSourceFiles(
  new Map([
    [
      'skin/main.lr2skin',
      new TextEncoder().encode(
        '#IMAGE,a.png\n#IF,90\n#SRC_IMAGE,0,0,0,0,8,8,1,1,0,0\n#DST_IMAGE,0,0,0,0,8,8,0,255,255,255,255\n#ENDIF\n',
      ),
    ],
  ]),
)!;
const BENCH_SONG = {
  chartPath: 'Songs/Bench/main.bms',
  chart: {
    bms: {},
    events: [{ channel: '11' }, { channel: '18' }],
  },
} satisfies lr2SkinAPI.LR2PlaySkinChart;
const BENCH_PMS_SONG = {
  chartPath: 'Songs/Bench/main.pms',
  chart: {
    bms: { player: 3 },
    events: [{ channel: '11' }, { channel: '17' }, { channel: '19' }],
  },
} satisfies lr2SkinAPI.LR2PlaySkinChart;

export function registerLR2SkinExportsCases(define: DefineBenchmarkCase): void {
  registerLR2SkinStateExportsCases(define);
  define('skin-lr2.autoDetectCanvasFromObservedCoordinates', {
    run: () => {
      lr2SkinAPI.autoDetectCanvasFromObservedCoordinates([
        [0, 0],
        [639, 479],
        [640, 480],
        [320, 240],
        [960, 720],
      ]);
    },
  });
  define('skin-lr2.decodeDDSImageData', {
    revision: 2,
    run: () => {
      lr2SkinAPI.decodeDDSImageData(BENCH_DDS);
    },
  });
  define('skin-lr2.decodeTGA', {
    revision: 2,
    run: () => {
      lr2SkinAPI.decodeTGA(BENCH_TGA);
    },
  });
  define('skin-lr2.discoverLR2Themes', {
    run: () => {
      lr2SkinAPI.discoverLR2Themes([
        BENCH_LR2_SKIN_FILE,
        BENCH_LR2_THEME_SELECT_FILE,
        makeBenchFile('LR2files/Theme/Bench/Play/play_7.lr2skin', BENCH_LR2_SKIN_BYTES),
        makeBenchFile('Songs/Bench/main.bms', '#TITLE bench'),
      ]);
    },
  });
  define('skin-lr2.informationTypeToKind', {
    run: () => {
      lr2SkinAPI.informationTypeToKind(0);
      lr2SkinAPI.informationTypeToKind(5);
      lr2SkinAPI.informationTypeToKind(7);
      lr2SkinAPI.informationTypeToKind(99);
    },
  });
  define('skin-lr2.informationTypeToPlayVariant', {
    run: () => {
      lr2SkinAPI.informationTypeToPlayVariant(0);
      lr2SkinAPI.informationTypeToPlayVariant(2);
      lr2SkinAPI.informationTypeToPlayVariant(4);
      lr2SkinAPI.informationTypeToPlayVariant(7);
    },
  });
  define('skin-lr2.isLR2SpecialGraphic', {
    run: () => {
      lr2SkinAPI.isLR2SpecialGraphic('playbg');
    },
  });
  define('skin-lr2.isTGAImage', {
    run: () => {
      lr2SkinAPI.isTGAImage(BENCH_TGA);
    },
  });
  define('skin-lr2.listLR2LongNoteSourceKinds', {
    run: () => {
      lr2SkinAPI.listLR2LongNoteSourceKinds('body', 'hln', 'reactive');
    },
  });
  define('skin-lr2.loadLR2SkinFromFiles', {
    run: async () => {
      await lr2SkinAPI.loadLR2SkinFromFiles([BENCH_LR2_SKIN_FILE]);
    },
  });
  define('skin-lr2.loadLR2SkinFromSourceFiles', {
    run: () => {
      lr2SkinAPI.loadLR2SkinFromSourceFiles(
        new Map([['LR2files/Theme/LR2/Play/play_7.lr2skin', BENCH_LR2_SKIN_BYTES]]),
      );
    },
  });
  define('skin-lr2.loadedLR2Skin', {
    run: () => {
      lr2SkinAPI.loadedLR2Skin(BENCH_CONDITIONAL_SKIN);
    },
  });
  define('skin-lr2.loadLR2SystemSound', {
    run: async () => {
      await lr2SkinAPI.loadLR2SystemSound([BENCH_SYSTEM_SOUND_FILE], 'scratch');
    },
  });
  define('skin-lr2.loadLR2ThemeBGM', {
    run: async () => {
      await lr2SkinAPI.loadLR2ThemeBGM([BENCH_SELECT_BGM_FILE], 'select');
    },
  });
  define('skin-lr2.loadLR2ThemeSkinsFromFiles', {
    run: async () => {
      await lr2SkinAPI.loadLR2ThemeSkinsFromFiles([BENCH_LR2_SKIN_FILE]);
    },
  });
  define('skin-lr2.parseLR2Font', {
    run: () => {
      lr2SkinAPI.parseLR2Font(BENCH_FONT_SOURCE);
    },
  });
  define('skin-lr2.peekLR2SkinInformationType', {
    run: () => {
      lr2SkinAPI.peekLR2SkinInformationType(BENCH_LR2_INFORMATION_BYTES);
    },
  });
  define('skin-lr2.pickLR2PlaySkin', {
    run: () => {
      lr2SkinAPI.pickLR2PlaySkin({ '7': BENCH_SKIN }, BENCH_SONG);
      lr2SkinAPI.pickLR2PlaySkin({ '9': BENCH_SKIN }, BENCH_PMS_SONG);
      lr2SkinAPI.pickLR2PlaySkin(
        { '14': BENCH_SKIN },
        { ...BENCH_SONG, chart: { ...BENCH_SONG.chart, bms: { player: 2 } } },
        { battleMode: 'AUTO' },
      );
    },
  });
  define('skin-lr2.pickLR2PlaySkinVariant', {
    run: () => {
      lr2SkinAPI.pickLR2PlaySkinVariant({ '7': BENCH_SKIN }, BENCH_SONG);
      lr2SkinAPI.pickLR2PlaySkinVariant({ '9': BENCH_SKIN }, BENCH_PMS_SONG);
      lr2SkinAPI.pickLR2PlaySkinVariant(
        { '14': BENCH_SKIN },
        { ...BENCH_SONG, chart: { ...BENCH_SONG.chart, bms: { player: 2 } } },
        { battleMode: 'AUTO' },
      );
    },
  });
  define('skin-lr2.pickLR2SystemSoundFile', {
    run: () => {
      lr2SkinAPI.pickLR2SystemSoundFile([BENCH_SYSTEM_SOUND_FILE], 'scratch');
    },
  });
  define('skin-lr2.pickLR2ThemeBGMFile', {
    run: () => {
      lr2SkinAPI.pickLR2ThemeBGMFile([BENCH_SELECT_BGM_FILE], 'select');
    },
  });
  define('skin-lr2.DxaArchivedFile', {
    run: () => {
      if (BENCH_DXA_FILE.read()?.length !== BENCH_DXA_FILE_SIZE) {
        throw new Error('The benchmark DXA did not unpack.');
      }
    },
  });
  define('skin-lr2.openDxaArchive', {
    run: () => {
      if (lr2SkinAPI.openDxaArchive(BENCH_DXA)?.files.length !== 1) throw new Error('The benchmark DXA did not open.');
    },
  });
  define('skin-lr2.openDxaArchivesAsFlatFiles', {
    run: () => {
      let flattenedCount = 0;
      for (const _entry of lr2SkinAPI.openDxaArchivesAsFlatFiles([['Play/parts/bench.dxa', BENCH_DXA]])) {
        flattenedCount += 1;
      }
      if (flattenedCount !== 1) throw new Error('The benchmark DXA did not open.');
    },
  });
  define('skin-lr2.readDxaArchive', {
    revision: 2,
    run: () => {
      if (lr2SkinAPI.readDxaArchive(BENCH_DXA)?.files[0]?.data.length !== BENCH_DXA_FILE_SIZE) {
        throw new Error('The benchmark DXA did not unpack.');
      }
    },
  });
  define('skin-lr2.readLR2FileBytes', {
    run: () => {
      lr2SkinAPI.readLR2FileBytes(BENCH_DXA_FILE);
    },
  });
  define('skin-lr2.readLR2SkinForState', {
    run: () => {
      lr2SkinAPI.readLR2SkinForState(BENCH_CONDITIONAL_SKIN, new Set([90]));
    },
  });
  define('skin-lr2.readLR2SkinWithConfig', {
    run: () => {
      lr2SkinAPI.readLR2SkinWithConfig(BENCH_CONDITIONAL_SKIN, { options: { SIDE: 901 } });
    },
  });
  define('skin-lr2.resolveLR2AssetBytes', {
    run: () => {
      lr2SkinAPI.resolveLR2AssetBytes(BENCH_SKIN, 'parts.tga');
    },
  });
  define('skin-lr2.readLR2HelpFile', {
    run: () => {
      lr2SkinAPI.readLR2HelpFile({ files: BENCH_SKIN.files, helpFiles: ['help/general.txt'] }, 0);
    },
  });
  define('skin-lr2.stringToLR2CharCodes', {
    run: () => {
      lr2SkinAPI.stringToLR2CharCodes('ABCあいう');
    },
  });
  define('skin-lr2.summarizeLR2PlaySkins', {
    run: () => {
      lr2SkinAPI.summarizeLR2PlaySkins({ '7': BENCH_SKIN });
    },
  });
  define('skin-lr2.unicodeToLR2CharCode', {
    run: () => {
      lr2SkinAPI.unicodeToLR2CharCode('あ');
    },
  });
}

function makeBenchFile(path: string, body: string | Uint8Array<ArrayBuffer>): File {
  const name = path.split('/').at(-1) ?? path;
  const file = new File([body], name);
  Object.defineProperty(file, 'webkitRelativePath', {
    configurable: true,
    enumerable: true,
    value: path,
  });
  return file;
}

/** An encrypted DXA archive of one compressed file, which unpacks to `size` bytes (a multiple of 32). */
function makeDxa(name: string, size: number): Uint8Array {
  // Four literals, then a back-reference that repeats them over 28 more bytes.
  const body = Array.from({ length: size / 32 }, (_, index) => [index & 0x7f, 1, 2, 3, 0xff, (28 - 4) << 3, 3]).flat();
  const payload = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0xff, ...body]);
  const names = new TextEncoder().encode(`\0\0\0\0\0\0\0\0${name}\0`);
  const tables = new DataView(new ArrayBuffer(names.length + 2 * 44 + 16));
  new Uint8Array(tables.buffer).set(names);
  const root = names.length;
  tables.setUint32(root + 4, 0x10, true);
  tables.setUint32(root + 40, 0xffffffff, true);
  const file = root + 44;
  tables.setUint32(file, 4, true);
  tables.setUint32(file + 4, 0x20, true);
  tables.setUint32(file + 36, size, true);
  tables.setUint32(file + 40, payload.length, true);
  const directory = file + 44;
  tables.setUint32(directory + 8, 1, true);
  tables.setUint32(directory + 12, 44, true);
  const header = new DataView(new ArrayBuffer(24));
  [0x44, 0x58, 3, 0].forEach((byte, index) => header.setUint8(index, byte));
  header.setUint32(4, tables.byteLength, true);
  header.setUint32(8, 24, true);
  header.setUint32(12, 24 + payload.length, true);
  header.setUint32(16, root, true);
  header.setUint32(20, directory, true);
  const key = [0x55, 0xaa, 0x20, 0x55, 0x55, 0x06, 0x55, 0xaa, 0x55, 0xd5, 0x7c, 0x66];
  const plain = [...new Uint8Array(header.buffer), ...payload, ...new Uint8Array(tables.buffer)];
  return Uint8Array.from(plain, (byte, index) => byte ^ key[index % key.length]!);
}

function makeBGRA32DDS(width: number, height: number, pixels: Uint8Array): Uint8Array {
  const header = new Uint8Array(128);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x20534444, true);
  view.setUint32(4, 124, true);
  view.setUint32(8, 0x000a1007, true);
  view.setUint32(12, height, true);
  view.setUint32(16, width, true);
  view.setUint32(76, 32, true);
  view.setUint32(80, 0x41, true);
  view.setUint32(88, 32, true);
  view.setUint32(92, 0x00ff0000, true);
  view.setUint32(96, 0x0000ff00, true);
  view.setUint32(100, 0x000000ff, true);
  view.setUint32(104, 0xff000000, true);
  const out = new Uint8Array(header.byteLength + pixels.byteLength);
  out.set(header, 0);
  out.set(pixels, header.byteLength);
  return out;
}

function makeLR2Skin(): lr2SkinAPI.LR2Skin {
  return {
    name: 'bench',
    scratchFlip: { scratchSide1P: 0, scratchSide2P: 0, flipSide: false, flipResult: false, reloadBanner: false },
    files: new Map([['parts.tga', BENCH_TGA]]),
  } as unknown as lr2SkinAPI.LR2Skin;
}
