import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { shouldImportBatchOutput } from './batch-recovery.ts';

Deno.test('Recover paid output without overwriting assembly, repairs or carries', () => {
  assertEquals(shouldImportBatchOutput(true, 'submitted'), true);
  assertEquals(shouldImportBatchOutput(true, 'prepared'), true);
  for (const status of ['assembled', 'returned', 'needs_repair', 'retry_next_batch', 'carried', 'failed']) {
    assertEquals(shouldImportBatchOutput(true, status), false);
  }
  assertEquals(shouldImportBatchOutput(false, 'submitted'), true);
});