import { describe, expect, test } from 'vite-plus/test';
import { extractFunctions } from './openlr2.ts';

const SOURCE = `#include "a.h"
int counter = 0;
int compare(const void *a, const void *b) {
	return 0;
}
int unused(int a) {
	return a;
}
int sound(int a) {
	return a;
}
//a comment
int helper(int a) {
	if (a) {
		return 1;
	}
	return sound(a);
}
int ParseChart(int *list) {
	// unused(1) in a comment
	qsort(list, 1, 4, compare);
	g->unused(2);
	return helper(1);
}
`;

describe('extractFunctions', () => {
  test('copies what the entry points call, and the functions they pass, in file order', () => {
    const extracted = extractFunctions(SOURCE, ['ParseChart']);
    expect(extracted.match(/^int \w+/gmu)).toEqual(['int compare', 'int sound', 'int helper', 'int ParseChart']);
    expect(extracted).toContain('return sound(a);\n}');
  });

  test('leaves out the functions the program replaces', () => {
    expect(extractFunctions(SOURCE, ['ParseChart'], ['sound'])).not.toContain('int sound');
  });

  test('fails when an entry point is missing', () => {
    expect(() => extractFunctions(SOURCE, ['ParseBMS'])).toThrow("OpenLR2's source has no ParseBMS");
  });
});
