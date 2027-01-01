/** 512 numbers in one row, as NumPy saves them: the square of their place. */
export function curveFile(): File {
  const header = "{'descr': '<f4', 'fortran_order': False, 'shape': (512,), }".padEnd(117)
  return new File(
    [
      new Uint8Array([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, 118, 0]),
      `${header}\n`,
      Float32Array.from({ length: 512 }, (_, at) => at * at),
    ],
    'profile.npy',
  )
}
