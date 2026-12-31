import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  D4_HZ,
  MOTIF_STEP,
  RECORDS,
  RECORD_IDS,
  bgmLayer,
  collectRecord,
  currentRecord,
  isRecordId,
  motifFrequencies,
  motifNotes,
  motifRootShift,
  recordTopics,
  semitoneToHz,
  switchRecord,
} from '../../src/sim/gramophone';

describe('gramophone records', () => {
  it('ships four collectible records with topic pools', () => {
    expect(RECORD_IDS).toEqual(['spring', 'summer', 'autumn', 'winter']);
    for (const id of RECORD_IDS) {
      expect(RECORDS[id].topics.length).toBeGreaterThan(0);
      expect(RECORDS[id].layer.length).toBeGreaterThan(0);
      expect(isRecordId(id)).toBe(true);
    }
    expect(isRecordId('nope')).toBe(false);
  });

  it('defaults to the season record and switches only to collected records', () => {
    const state = createNewSave(42, 1);
    expect(currentRecord(state).id).toBe('spring');
    expect(switchRecord(state, 'summer').ok).toBe(false);
    expect(switchRecord(state, 'nope').ok).toBe(false);
    expect(collectRecord(state, 'summer')).toBe(true);
    expect(collectRecord(state, 'summer')).toBe(false);
    expect(collectRecord(state, 'nope')).toBe(false);
    expect(switchRecord(state, 'summer').ok).toBe(true);
    expect(currentRecord(state).id).toBe('summer');
    expect(recordTopics(state)).toEqual(RECORDS.summer.topics);
    state.day = 35;
    expect(currentRecord(state).id).toBe('summer');
    state.flags['gramophone:record'] = 99;
    expect(currentRecord(state).id).toBe('spring');
  });

  it('drops the drums at night via the BGM layer', () => {
    const state = createNewSave(42, 1);
    state.minutes = 10 * 60;
    expect(bgmLayer(state)).toEqual({ layer: 'accordion', bpm: 96, night: false });
    state.minutes = 23 * 60;
    expect(bgmLayer(state)).toEqual({ layer: 'accordion', bpm: 68, night: true });
    state.day = 91;
    state.minutes = 10 * 60;
    state.flags['gramophone:record'] = 3;
    expect(bgmLayer(state).layer).toBe('bass');
  });
});

describe('three note motif', () => {
  it('shifts the root by at most five semitones', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const shift = motifRootShift(seed);
      expect(shift).toBeGreaterThanOrEqual(-MOTIF_STEP);
      expect(shift).toBeLessThanOrEqual(MOTIF_STEP);
    }
    expect(motifNotes(42, [0, 2, 5])).toEqual(motifNotes(42, [0, 2, 5]));
    const notes = motifNotes(42, [0, 2, 5]);
    expect(notes[1] - notes[0]).toBe(2);
  });

  it('converts semitones to frequencies', () => {
    expect(semitoneToHz(0)).toBe(D4_HZ);
    expect(semitoneToHz(12)).toBeCloseTo(D4_HZ * 2, 1);
    const freqs = motifFrequencies(42, [0, 4, 7]);
    expect(freqs).toHaveLength(3);
    expect(freqs[0]).toBeGreaterThan(0);
  });
});
