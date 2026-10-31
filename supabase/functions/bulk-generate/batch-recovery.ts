export function shouldImportBatchOutput(isDeepInfra: boolean, status: string): boolean {
  return !isDeepInfra || status === 'submitted' || status === 'prepared';
}