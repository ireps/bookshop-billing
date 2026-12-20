import { create } from 'zustand'
interface UpdateState { ready: boolean; apply: () => void; setReady: (apply: () => void) => void; dismiss: () => void }
export const useUpdateStore = create<UpdateState>(() => ({ ready: false, apply: () => {}, setReady: () => {}, dismiss: () => {} }))
