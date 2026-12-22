import { Component, Input } from '@angular/core';
import { NoncedDimensionDirective } from '@hmcts/opal-frontend-common/directives/nonced-dimension';

@Component({
  selector: 'opal-lib-custom-scrollable-panes',
  imports: [NoncedDimensionDirective],
  templateUrl: './custom-scrollable-panes.component.html',
  styleUrl: './custom-scrollable-panes.component.scss',
})
export class CustomScrollablePanesComponent {
  @Input({ required: false }) public height: string = '100%';
}
