export interface AIConfig {
  models: {
    transcription: string;
    textGeneration: string;
  };
  limits: {
    timeoutMs: number;
    maxOutputTokens: number;
    maxCostPerTenantPerMonth: number;
  };
}

export const aiConfig: AIConfig = {
  models: {
    transcription: process.env.GEMINI_TRANSCRIPTION_MODEL?.trim() || 'gemini-2.5-flash',
    textGeneration: 'gemini-1.5-pro'
  },
  limits: {
    timeoutMs: 30000,
    maxOutputTokens: 2048,
    maxCostPerTenantPerMonth: 50.0 // $50 limit for demo purposes
  }
};
