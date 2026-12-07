import { Component, DestroyRef, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, apiErrorMessage } from '../../core/api.service';

interface Turnstile {
  render(
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      'expired-callback': () => void;
      'error-callback': () => void;
    },
  ): string;
  reset(id: string): void;
  remove(id: string): void;
}

let loadingTurnstile: Promise<Turnstile> | undefined;
function turnstile(): Promise<Turnstile> {
  const browser = window as Window & { turnstile?: Turnstile };
  if (browser.turnstile) return Promise.resolve(browser.turnstile);
  loadingTurnstile ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    const timer = setTimeout(() => fail(), 8000);
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('CAPTCHA no disponible'));
    };
    script.addEventListener(
      'load',
      () => {
        clearTimeout(timer);
        if (browser.turnstile) resolve(browser.turnstile);
        else fail();
      },
      { once: true },
    );
    script.addEventListener('error', fail, { once: true });
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    loadingTurnstile = undefined;
    throw error;
  });
  return loadingTurnstile;
}

@Component({
  selector: 'app-dni-verification',
  template: `
    <details class="identity-check" (toggle)="toggle($event)">
      <summary>Verificar mi identidad y completar mis datos</summary>
      <p>
        Usaremos el DNI confirmado por el proveedor de identidad para solicitar tus nombres y
        apellidos a ApiPeruDev. También puedes completar el formulario manualmente.
      </p>
      <label class="check">
        <input
          type="checkbox"
          [checked]="consent()"
          (change)="consent.set($any($event.target).checked)"
        />
        Autorizo el uso de mi DNI para completar esta inscripción.
      </label>
      <div #captcha></div>
      <button
        class="btn btn--quiet"
        type="button"
        [disabled]="!consent() || !token() || busy()"
        (click)="start()"
      >
        {{ busy() ? 'Iniciando…' : 'Verificar mi DNI' }}
      </button>
      <p class="field-error" aria-live="polite">{{ error() }}</p>
    </details>
  `,
  styles: `
    :host {
      display: block;
      margin-top: 0.5rem;
    }
    .identity-check {
      padding: 0.8rem 0;
    }
    summary {
      cursor: pointer;
      font-weight: 700;
    }
    .check {
      margin-bottom: 0.75rem;
    }
    .field-error:empty {
      display: none;
    }
  `,
})
export class DniVerification {
  readonly documentNumber = input.required<string>();
  readonly siteKey = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly captcha = viewChild.required<ElementRef<HTMLElement>>('captcha');
  protected readonly busy = signal(false);
  protected readonly consent = signal(false);
  protected readonly token = signal('');
  protected readonly error = signal('');
  private widget?: { api: Turnstile; id: string };
  private rendering = false;
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      if (this.widget) this.widget.api.remove(this.widget.id);
    });
  }

  protected async toggle(event: Event) {
    if (
      !(event.target instanceof HTMLDetailsElement) ||
      !event.target.open ||
      this.widget ||
      this.rendering
    )
      return;
    try {
      this.rendering = true;
      const api = await turnstile();
      if (this.destroyed) return;
      const id = api.render(this.captcha().nativeElement, {
        sitekey: this.siteKey(),
        action: 'inscripcion_dni',
        callback: (token) => {
          this.token.set(token);
          this.error.set('');
        },
        'expired-callback': () => this.token.set(''),
        'error-callback': () => {
          this.token.set('');
          this.error.set('No pudimos cargar el CAPTCHA. Puedes escribir tus datos manualmente.');
        },
      });
      this.widget = { api, id };
    } catch {
      this.error.set('No pudimos cargar el CAPTCHA. Puedes escribir tus datos manualmente.');
    } finally {
      this.rendering = false;
    }
  }

  protected async start() {
    if (!this.consent() || !this.token() || this.busy()) return;
    this.busy.set(true);
    try {
      const outcome = await firstValueFrom(
        this.api.startIdentityVerification(this.documentNumber().trim(), this.token()),
      );
      if (!this.destroyed) window.location.assign(outcome.authorizationUrl);
    } catch (error) {
      this.error.set(
        apiErrorMessage(
          error,
          'La verificación no está disponible. Puedes escribir tus datos manualmente.',
        ),
      );
      this.token.set('');
      if (this.widget) this.widget.api.reset(this.widget.id);
    } finally {
      this.busy.set(false);
    }
  }
}
