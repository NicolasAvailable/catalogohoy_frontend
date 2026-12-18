import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  BaseComponent,
  confirmPasswordValidator,
  whiteSpacesValidator,
} from '@shared/presenter';
import {
  ButtonComponent,
  InputMessageComponent,
  InputPasswordComponent,
} from '@ui';
import { AuthenticationFacade } from '../../../application';
import { ResetPasswordCredentials } from '../../../domain';

@Component({
  selector: 'app-reset-password',
  imports: [
    ReactiveFormsModule,
    InputPasswordComponent,
    InputMessageComponent,
    ButtonComponent,
    TranslocoPipe,
    RouterLink,
  ],
  templateUrl: './reset-password.html',
})
export class ResetPassword extends BaseComponent implements OnInit {
  private readonly authenticationFacade = inject(AuthenticationFacade);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  public readonly form = inject(FormBuilder).group(
    {
      password: [
        '',
        [Validators.required, Validators.minLength(6), whiteSpacesValidator()],
      ],
      confirmPassword: ['', [Validators.required, whiteSpacesValidator()]],
    },
    {
      validators: confirmPasswordValidator,
    }
  );

  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  /** Link de "crea tu contraseña" de una cuenta hecha por Otto en WhatsApp
   *  (?th=<token_hash>&nueva=1). El token se canjea recién al confirmar. */
  public readonly tokenHash = signal<string | null>(null);
  public readonly isNewAccount = signal(false);
  public readonly linkError = signal<string | null>(null);

  ngOnInit() {
    const query = this.route.snapshot.queryParamMap;
    const th = query.get('th');
    if (th) {
      this.tokenHash.set(th);
      this.isNewAccount.set(query.get('nueva') === '1');
      return;
    }
    this.route.fragment.subscribe((fragment) => {
      const params = new URLSearchParams(fragment as string);
      const error = params.get('error');
      if (error) {
        this.router.navigate(['/login']);
      }
      if (!this.accessToken) {
        this.accessToken = params.get('access_token');
        this.refreshToken = params.get('refresh_token');
      }
      if (!this.accessToken) {
        this.router.navigate(['/login']);
      }
    });
  }

  public async send() {
    if (!this.form.valid) return;
    const { password } = this.form.value;
    const tokenHash = this.tokenHash();
    if (tokenHash) {
      this.linkError.set(null);
      const result = await this.authenticationFacade.activateAccount({
        tokenHash,
        password: password as string,
        isNew: this.isNewAccount(),
      });
      result
        .mapRight((url) => (window.location.href = url))
        .mapLeft(() =>
          this.linkError.set(
            'Este link ya se usó o venció. Pídele uno nuevo a Otto por WhatsApp o'
          )
        );
      return;
    }
    if (this.accessToken) {
      const result = await this.authenticationFacade.resetPassword({
        password: password,
        accessToken: this.accessToken,
        refreshToken: this.refreshToken,
      } as ResetPasswordCredentials);
      result.mapRight(() => this.router.navigate(['/login']));
    }
  }
}
