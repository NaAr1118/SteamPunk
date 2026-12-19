// Pure game logic lives in src/logic so it can be unit-tested without a browser.

/** Angular speed of a driven gear, from the driver's speed and tooth counts. */
export function drivenGearSpeed(driverSpeed: number, driverTeeth: number, drivenTeeth: number): number {
  if (driverTeeth <= 0 || drivenTeeth <= 0) throw new Error('teeth must be positive');
  // Meshed gears turn in opposite directions.
  return -(driverSpeed * driverTeeth) / drivenTeeth;
}
