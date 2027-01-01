import type { SessionView } from '@/contract';
import { z } from 'zod';

// Ajustes del núcleo que la UI usa solo para mostrar (vista previa del recargo, minutos de la
// ventana). El servidor aplica los valores reales; si llegan mal, la UI usa valores prudentes.
const schema = z.object({
  card_surcharge: z.number().min(0).max(0.5),
  item_edit_window_minutes: z.number().int().min(0).max(60),
  waiters_collect: z.boolean().default(false),
});

export interface CoreSettingsView {
  cardSurcharge: number;
  editWindowMinutes: number;
  waitersCollect: boolean;
}

export function coreSettings(session: Pick<SessionView, 'settings'>): CoreSettingsView {
  const parsed = schema.safeParse(session.settings.core);
  return parsed.success
    ? {
        cardSurcharge: parsed.data.card_surcharge,
        editWindowMinutes: parsed.data.item_edit_window_minutes,
        waitersCollect: parsed.data.waiters_collect,
      }
    : { cardSurcharge: 0, editWindowMinutes: 0, waitersCollect: false };
}
