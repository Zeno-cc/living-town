import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  BOARD_TUTORIAL_FLAG,
  PORCH_CLAIM,
  PORCH_LISTEN_LINE,
  PORCH_MINUTES,
  PORCH_RUMOR_CONFIDENCE,
  PORCH_SLEPT_LINE,
  createPorch,
  knockPorch,
  porchActive,
  porchSlipAvailable,
  resolvePorch,
  settlePorchSleep,
  slipNotes,
  slipText,
} from '../../src/sim/porch';

describe('M17 first night porch visitor', () => {
  it('knocks at 23:00 on day 1 only', () => {
    expect(createPorch()).toEqual({ resolved: false, choice: null, slip: false, knocked: false });
    expect(PORCH_MINUTES).toBe(23 * 60);
    expect(PORCH_RUMOR_CONFIDENCE).toBe(0.6);
    expect(PORCH_CLAIM).toBe('新来的农场主运气好');

    const state = createNewSave(42, 0);
    state.minutes = 22 * 60 + 59;
    expect(porchActive(state)).toBe(false);
    expect(knockPorch(state)).toBe(false);
    state.minutes = PORCH_MINUTES;
    expect(porchActive(state)).toBe(true);
    expect(knockPorch(state)).toBe(true);
    expect(state.porch.knocked).toBe(true);
    expect(porchActive(state)).toBe(false);

    const other = createNewSave(42, 0);
    other.day = 2;
    other.minutes = PORCH_MINUTES;
    expect(porchActive(other)).toBe(false);
  });

  it('listens for a wrong rumor and an old score, or ignores for a slip', () => {
    const state = createNewSave(42, 0);
    expect(resolvePorch(state, 'listen').ok).toBe(false);
    state.minutes = PORCH_MINUTES;
    const listened = resolvePorch(state, 'listen');
    expect(listened.ok).toBe(true);
    expect(listened.message).toBe(PORCH_LISTEN_LINE);
    expect(state.porch.resolved).toBe(true);
    expect(state.porch.choice).toBe('listen');
    expect(state.flags[BOARD_TUTORIAL_FLAG]).toBe(1);
    expect(resolvePorch(state, 'ignore').ok).toBe(false);

    const silent = createNewSave(42, 0);
    silent.minutes = PORCH_MINUTES;
    const ignored = resolvePorch(silent, 'ignore');
    expect(ignored.ok).toBe(true);
    expect(silent.porch.slip).toBe(true);
    expect(porchSlipAvailable(silent)).toBe(true);
    expect(porchSlipAvailable(state)).toBe(false);
  });

  it('leaves a slip in the mailbox when the player slept before 23:00', () => {
    const state = createNewSave(42, 0);
    expect(settlePorchSleep(state)).toBe(false);
    state.day = 2;
    expect(settlePorchSleep(state)).toBe(true);
    expect(state.porch).toEqual({ resolved: true, choice: 'slept', slip: true, knocked: true });
    expect(settlePorchSleep(state)).toBe(false);
    expect(PORCH_SLEPT_LINE).toContain('信箱');

    const listened = createNewSave(42, 0);
    listened.minutes = PORCH_MINUTES;
    resolvePorch(listened, 'listen');
    listened.day = 2;
    expect(settlePorchSleep(listened)).toBe(false);

    const notes = slipNotes([0, 4, 7, 10]);
    expect(notes).toEqual([0, 4, 7]);
    expect(slipText(notes)).toBe('纸片上画着三个音：0 4 7');
    expect(slipText([-2, 3])).toContain('♭');
  });
});
