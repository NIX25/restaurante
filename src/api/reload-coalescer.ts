/**
 * Recargas de un recurso que se pide seguido (avisos en tiempo real): como mucho una petición en
 * camino. Si piden recargar mientras tanto, al terminar se hace una sola recarga más con lo último.
 * Así una ráfaga de avisos ni deja la pantalla sin datos (cancelar cada vez la dejaba vieja) ni
 * multiplica la carga del servidor (no cancelar mandaba una petición por aviso).
 */
export class ReloadCoalescer {
  #running = false;
  #dirty = false;

  /** true si hay que pedir ya; false si se anotó para después de la que va en camino. */
  request(): boolean {
    if (this.#running) {
      this.#dirty = true;
      return false;
    }
    this.#running = true;
    return true;
  }

  /** Terminó la que iba en camino: true si hay que pedir otra vez (llegaron avisos mientras). */
  finish(): boolean {
    if (this.#dirty) {
      this.#dirty = false;
      return true;
    }
    this.#running = false;
    return false;
  }
}
