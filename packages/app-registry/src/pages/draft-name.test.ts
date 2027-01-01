import { expect, test } from 'vite-plus/test';
import { DRAFT_STATES } from '../db/schema.ts';
import { draftName } from './draft-name.ts';
import { pageText } from './text.ts';

const en = pageText('en');
const ja = pageText('ja');

test('a registration is called by its title in every state', () => {
  for (const state of DRAFT_STATES) expect(draftName(en, { state, title: 'Untitled' })).toBe('Untitled');
});

test('a registration whose charts were not read yet is a new track', () => {
  for (const state of ['DRAFT', 'UPLOADING', 'UPLOADED', 'SCANNING'] as const) {
    expect(draftName(en, { state, title: null })).toBe('New track');
    expect(draftName(ja, { state })).toBe('新しい楽曲');
  }
});

test('a registration whose charts name no title says that it is missing', () => {
  for (const state of ['NEEDS_FIX', 'SCANNED', 'READY', 'FAILED'] as const) {
    expect(draftName(en, { state, title: '' })).toBe('Title not set');
    expect(draftName(ja, { state, title: null })).toBe('曲名未設定');
  }
});
