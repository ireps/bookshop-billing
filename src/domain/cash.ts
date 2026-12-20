/** Change to give back for the cash received, or how much is still short. */
export function changeDue(tenderedPaise: number, duePaise: number): { changePaise: number; shortPaise: number } {
  return { changePaise: Math.max(0, tenderedPaise - duePaise), shortPaise: Math.max(0, duePaise - tenderedPaise) }
}
