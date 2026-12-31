import { describe, expect, test } from 'vitest';
import { checkPet } from '../../src/core/pet/pet.js';
import type { DayRecord, DaysOff } from '../../src/core/types.js';
import { day, session } from './support/builders.js';

const pet = { name: 'Mochi', adoptedOn: '2026-12-01' };
const met = (...dates: string[]): DayRecord[] => dates.map((date) => day(`2026-12-${date}`, 60));
const check = (days: DayRecord[], today: string, daysOff: DaysOff[] = [], open: string | null = null) => {
  const { health, missedDays, diedOn } = checkPet(
    pet,
    days,
    daysOff,
    `2026-12-${today}`,
    open === null ? null : session({ logicalDate: `2026-12-${open}` }),
  );
  return [health, missedDays, diedOn];
};

describe('missed days in a row', () => {
  test('adoption day and today never count', () => {
    expect(check([], '01')).toEqual(['happy', 0, null]);
    expect(check([], '02')).toEqual(['happy', 0, null]);
  });

  test('1 is sad, 2 is sick, 3 is the end, on the third of them', () => {
    expect(check([], '03')).toEqual(['sad', 1, null]);
    expect(check([], '04')).toEqual(['sick', 2, null]);
    expect(check([], '05')).toEqual(['dead', 3, '2026-12-04']);
  });

  test('a day with some focus but short of its goal is missed', () => {
    expect(check([day('2026-12-02', 59)], '03')).toEqual(['sad', 1, null]);
    expect(check([day('2026-12-02', 20, 20)], '03')).toEqual(['happy', 0, null]);
  });

  test('one good day cures, and it can be today', () => {
    expect(check(met('04'), '05')).toEqual(['happy', 0, null]);
    expect(check(met('04'), '04')).toEqual(['happy', 0, null]);
    expect(check(met('04'), '06')).toEqual(['sad', 1, null]);
  });

  test('missed days with good ones between never add up', () => {
    expect(check(met('03', '05', '07', '09'), '10')).toEqual(['happy', 0, null]);
  });

  test('good days after the end change nothing', () => {
    expect(check(met('05', '06', '07'), '08')).toEqual(['dead', 3, '2026-12-04']);
  });

  test('a clock set back to before the adoption does no harm', () => {
    expect(checkPet(pet, [], [], '2026-11-01', null).health).toBe('happy');
  });

  test('works across a year', () => {
    const adopted = { name: 'Mochi', adoptedOn: '2026-12-30' };
    expect(checkPet(adopted, [], [], '2027-01-02', null)).toMatchObject({ health: 'sick', missedDays: 2 });
    expect(checkPet(adopted, [], [], '2027-01-03', null).diedOn).toBe('2027-01-02');
  });
});

describe('days off', () => {
  test('are not missed, first and last included', () => {
    const off = [{ from: '2026-12-02', to: '2026-12-10' }];
    expect(check([], '11', off)).toEqual(['happy', 0, null]);
    expect(check([], '12', off)).toEqual(['sad', 1, null]);
  });

  test('last for as long as they are not ended', () => {
    expect(check([], '30', [{ from: '2026-12-02', to: null }])).toEqual(['happy', 0, null]);
  });

  test('protect but do not cure', () => {
    const off = [{ from: '2026-12-03', to: '2026-12-08' }];
    expect(check([], '09', off)).toEqual(['sad', 1, null]);
    expect(check([], '10', off)).toEqual(['sick', 2, null]);
  });

  test('cannot bring back a pet that had already died', () => {
    expect(check([], '09', [{ from: '2026-12-05', to: null }])).toEqual(['dead', 3, '2026-12-04']);
  });
});

describe('a session left open on an earlier day', () => {
  test('its day is not judged until it ends', () => {
    expect(check([], '03', [], '02')).toEqual(['happy', 0, null]);
  });

  test('keeps the pet from dying, however long ago', () => {
    expect(check([], '20', [], '02')).toEqual(['sick', 2, null]);
    expect(check([], '20', [], '10')).toEqual(['sick', 2, null]);
  });

  test("today's session protects nothing", () => {
    expect(check([], '05', [], '05')).toEqual(['dead', 3, '2026-12-04']);
  });
});
