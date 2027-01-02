import { ApiError } from './client';

// Códigos del contrato (plan 03 §4) → texto para el personal. Uno solo para todas las pantallas.
const messages: Record<string, string> = {
  network_error: 'No hay conexión con el servidor. Revisa la red del local.',
  forbidden: 'Tu rol no puede hacer esto.',
  not_found: 'Ya no existe. Recarga la pantalla.',
  validation_error: 'Algún dato no es válido. Revísalo.',
  module_inactive: 'Esta sección no está activa.',
  access_denied: 'Tu rol no puede hacer esto.',
  edit_window_expired: 'Ya pasó el tiempo para cambiarlo. Pídelo a la caja.',
  tab_closed: 'La cuenta ya está cerrada.',
  item_voided: 'Ese pedido ya está anulado.',
  combo_child: 'Es parte de un combo: cambia el combo completo.',
  no_open_cash_closure: 'La caja no ha abierto la jornada.',
  cash_closure_already_open: 'Ya hay una jornada abierta.',
  cash_closure_closed: 'Esa jornada ya está cerrada.',
  balance_not_zero: 'La cuenta todavía tiene saldo.',
  payment_exceeds_balance: 'El pago es mayor que el saldo.',
  resource_busy: 'Esa mesa de billar está en uso con otra cuenta.',
  invalid_block: 'Ese bloque de tiempo no existe para esta mesa.',
  session_ended: 'Esa sesión ya terminó. Actualiza la pantalla.',
  not_delivered: 'Ese pedido no estaba marcado como listo.',
  undo_expired: 'Ya pasó el tiempo para deshacerlo.',
  nothing_to_review: 'Ya estaba revisado.',
  table_occupied: 'Esa mesa ya está ocupada. Actualiza la pantalla.',
  payment_not_pending: 'Ese pago ya no está pendiente.',
  pending_collections: 'Hay cobros de meseros sin confirmar. Confírmalos o recházalos primero.',
  invalid_reference: 'El producto o dato ya no está disponible.',
  note_required: 'Escribe una nota que explique la diferencia.',
  pending_not_allowed: 'Solo una transferencia puede quedar pendiente.',
  future_occurred_at: 'La hora no puede ser futura.',
  no_cash_closure_for_time: 'No hay jornada para esa hora.',
  name_taken: 'Ese nombre ya existe.',
  request_closed: 'Eso ya se compró o se quitó de la lista. Actualiza la pantalla.',
  purchase_voided: 'Esa compra ya estaba anulada.',
  purchase_not_latest: 'Solo se puede anular la última compra de este artículo.',
  purchase_counted: 'Ya se contó después de esa compra: corrige con un conteo.',
  too_many_attempts: 'Demasiados intentos. Espera unos minutos y vuelve a probar.',
  invalid_combo_mix: 'El reparto del combo no cuadra. Revisa las cantidades.',
  invalid_code: 'Ese código no sirve: revisa que esté bien escrito o pide uno nuevo.',
  already_staff: 'Tu cuenta ya tiene un puesto en este negocio.',
  last_owner: 'El negocio necesita al menos un dueño activo.',
  staff_inactive: 'Esa persona está dada de baja: actívala primero.',
  not_staff: 'Tu cuenta no tiene puesto en este negocio.',
  business_required: 'Elige el negocio donde trabajas.',
  server_error: 'El servidor falló. Intenta otra vez.',
  order_closed: 'Ese pedido ya está listo o cancelado. Actualiza la pantalla.',
  box_known_exceeds_total: 'Los costos que anotaste suman más que lo que pagaste por la caja.',
  box_known_not_total: 'Si anotas el costo de todos, tienen que sumar lo que pagaste.',
  purchase_in_box: 'Esa compra es parte de una caja: no se anula una línea sola.',
  category_in_use: 'Esa categoría tiene productos a la venta: muévelos antes de quitarla.',
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'server_error' && error.field) {
      return `El servidor falló (código ${error.field}). Intenta otra vez; si sigue, avisa a quien administra la app.`;
    }
    return (
      messages[error.code] ??
      (error.status >= 500 ? 'El servidor falló. Intenta otra vez.' : 'No se pudo completar.')
    );
  }
  return 'No se pudo completar.';
}
