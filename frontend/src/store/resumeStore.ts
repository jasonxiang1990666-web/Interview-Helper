import { create } from 'zustand'

interface ResumeState {
  name: string
  text: string
  setResume: (name: string, text: string) => void
  setText: (text: string) => void
  clear: () => void
}

// The resume is intentionally kept only in memory for this browser session.
export const useResumeStore = create<ResumeState>((set) => ({
  name: '',
  text: '',
  setResume: (name, text) => set({ name, text }),
  setText: (text) => set({ text }),
  clear: () => set({ name: '', text: '' }),
}))
