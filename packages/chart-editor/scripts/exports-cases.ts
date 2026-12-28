import * as editorAPI from '@be-music/chart-editor';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';

export function registerEditorExportsCases(define: DefineBenchmarkCase): void {
  define('chart-editor.importChart', {
    ioBound: true,
    run: async (fixtures) => {
      await editorAPI.importChart(fixtures.paths.bmsPath);
    },
  });
  define('chart-editor.loadJSONFile', {
    ioBound: true,
    run: async (fixtures) => {
      await editorAPI.loadJSONFile(fixtures.paths.jsonPath);
    },
  });
  define('chart-editor.saveJSONFile', {
    ioBound: true,
    run: async (fixtures) => {
      await editorAPI.saveJSONFile(fixtures.paths.editorSavePath, fixtures.sampleBmsJSON);
    },
  });
  define('chart-editor.exportChart', {
    ioBound: true,
    run: async (fixtures) => {
      await editorAPI.exportChart(fixtures.paths.editorExportBMSPath, fixtures.sampleBmsJSON);
    },
  });
  define('chart-editor.setMetadata', {
    revision: 2,
    run: (fixtures) => {
      editorAPI.setMetadata(fixtures.largeBmsJSON, 'title', 'Updated by benchmark');
    },
  });
  define('chart-editor.addNote', {
    revision: 2,
    run: (fixtures) => {
      editorAPI.addNote(fixtures.largeBmsJSON, {
        measure: 50,
        channel: '11',
        positionNumerator: 1,
        positionDenominator: 4,
        value: '01',
      });
    },
  });
  define('chart-editor.deleteNote', {
    revision: 2,
    run: (fixtures) => {
      editorAPI.deleteNote(fixtures.largeBmsJSON, {
        measure: 50,
        channel: '11',
        positionNumerator: 0,
        positionDenominator: 2,
      });
    },
  });
  define('chart-editor.listNotes', {
    revision: 2,
    run: (fixtures) => {
      editorAPI.listNotes(fixtures.largeBmsJSON, 50);
    },
  });
  define('chart-editor.createBlankJSON', {
    run: () => {
      editorAPI.createBlankJSON();
    },
  });
}
