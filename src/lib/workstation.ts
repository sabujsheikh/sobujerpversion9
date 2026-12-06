export type WorkstationRole = 'standard' | 'cash_counter';

export interface WorkstationConfig {
  role: WorkstationRole;
  name: string;
  updatedAt?: string;
}

export const WORKSTATION_STORAGE_KEY = 'mirage_workstation_config';
export const WORKSTATION_CHANGED_EVENT = 'mirage:workstation-changed';

export const DEFAULT_WORKSTATION_CONFIG: WorkstationConfig = {
  role: 'standard',
  name: 'Standard ERP Terminal',
};

export function getWorkstationConfig(): WorkstationConfig {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_WORKSTATION_CONFIG };
  }
  try {
    const raw = localStorage.getItem(WORKSTATION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKSTATION_CONFIG };
    const parsed = JSON.parse(raw);
    const role: WorkstationRole = parsed?.role === 'cash_counter' ? 'cash_counter' : 'standard';
    const defaultName = role === 'cash_counter' ? 'Cash Counter' : DEFAULT_WORKSTATION_CONFIG.name;
    const name = typeof parsed?.name === 'string' && parsed.name.trim() ? parsed.name.trim() : defaultName;
    return {
      role,
      name,
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { ...DEFAULT_WORKSTATION_CONFIG };
  }
}

export function setWorkstationConfig(input: {
  role: WorkstationRole;
  name?: string;
}): WorkstationConfig {
  const role: WorkstationRole = input.role === 'cash_counter' ? 'cash_counter' : 'standard';
  const defaultName = role === 'cash_counter' ? 'Cash Counter' : DEFAULT_WORKSTATION_CONFIG.name;
  const next: WorkstationConfig = {
    role,
    name: input.name && input.name.trim() ? input.name.trim() : defaultName,
    updatedAt: new Date().toISOString(),
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(WORKSTATION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(WORKSTATION_CHANGED_EVENT, { detail: next }));
    } catch {
      // ignore event dispatch errors in constrained environments
    }
  }
  return next;
}

export function isCashCounterWorkstationConfig(config?: WorkstationConfig | null): boolean {
  return (config ?? getWorkstationConfig()).role === 'cash_counter';
}
