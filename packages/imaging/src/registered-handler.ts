import type {
  RegisteredMeasurementRequest,
  RegisteredMeasurementResponse,
} from '@pji-workbench/contracts'

export type RegisteredHandler = (
  image: File,
  request: RegisteredMeasurementRequest,
  signal: AbortSignal,
) => Promise<RegisteredMeasurementResponse>
