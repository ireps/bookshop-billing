import type { LocalRepository } from '../db/localRepository'
/* eslint-disable @typescript-eslint/no-explicit-any */
export class ReportService {
  constructor(_repository: LocalRepository) {}
  async booksSold(_fairId?: string): Promise<any[]> { throw new Error('Not implemented') }
  async salesByDay(_fairId?: string): Promise<any[]> { throw new Error('Not implemented') }
  async stockReport(_fairId?: string): Promise<any[]> { throw new Error('Not implemented') }
  async partnerStatement(_partnerId: string, _fairId?: string): Promise<any> { throw new Error('Not implemented') }
  async fairCloseSummary(_closeId: string): Promise<any> { throw new Error('Not implemented') }
  async homeSnapshot(_today: string): Promise<any[]> { throw new Error('Not implemented') }
}
export async function billsCsv(_repository: LocalRepository, _fairId?: string): Promise<string> { throw new Error('Not implemented') }
export function partnerStatementCsv(_statement: unknown): string { throw new Error('Not implemented') }
