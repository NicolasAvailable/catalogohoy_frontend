import { shiftHourMatrix } from './active-hours';

const empty = () => Array.from({ length: 7 }, () => new Array(24).fill(0));

describe('shiftHourMatrix', () => {
  it('pasa al día anterior al restar horas antes de medianoche UTC', () => {
    const m = empty();
    m[1][2] = 5; // lunes 02:00 UTC
    const out = shiftHourMatrix(m, -4);
    expect(out[0][22]).toBe(5); // domingo 22:00 en UTC-4
  });

  it('pasa al día siguiente y da la vuelta de sábado a domingo', () => {
    const m = empty();
    m[6][23] = 3; // sábado 23:00 UTC
    const out = shiftHourMatrix(m, 2);
    expect(out[0][1]).toBe(3);
  });
});
