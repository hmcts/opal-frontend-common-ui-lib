import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HeaderBackLinkService } from '@hmcts/opal-frontend-common/services/header-back-link-service';
import type { HeaderBackLink } from '@hmcts/opal-frontend-common/services/header-back-link-service';

@Component({
  selector: 'opal-lib-header-back-link',
  imports: [RouterLink],
  templateUrl: './header-back-link.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HeaderBackLinkComponent {
  public readonly current = inject(HeaderBackLinkService).current;

  public onActionClick(event: MouseEvent, link: Extract<HeaderBackLink, { kind: 'action' }>): void {
    event.preventDefault();
    link.onClick(event);
  }
}
