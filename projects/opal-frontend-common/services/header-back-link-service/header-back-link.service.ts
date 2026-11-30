import { computed, DestroyRef, Injectable, Signal, signal, WritableSignal } from '@angular/core';
import { HeaderBackLink, HeaderBackLinkRegistration } from './header-back-link.types';

interface Registration {
  source: Signal<HeaderBackLink | null>;
  active: WritableSignal<boolean>;
}

@Injectable({ providedIn: 'root' })
export class HeaderBackLinkService {
  private readonly registrations = signal<readonly Registration[]>([]);

  public readonly current = computed(() => {
    const registrations = this.registrations();
    for (let index = registrations.length - 1; index >= 0; index--) {
      const registration = registrations[index];
      if (registration.active()) {
        const link = registration.source();
        if (link) {
          return link;
        }
      }
    }
    return null;
  });

  /** A page owns its registration until it is destroyed or explicitly disposes it. */
  public register(source: Signal<HeaderBackLink | null>, owner: DestroyRef): HeaderBackLinkRegistration {
    const registration: Registration = { source, active: signal(true) };
    this.registrations.update((registrations) => [...registrations, registration]);

    let disposed = false;
    const dispose = (): void => {
      if (disposed) {
        return;
      }
      disposed = true;
      this.registrations.update((registrations) => registrations.filter((item) => item !== registration));
    };
    owner.onDestroy(dispose);

    return {
      setActive: (active) => {
        if (!disposed) {
          registration.active.set(active);
        }
      },
      dispose,
    };
  }
}
