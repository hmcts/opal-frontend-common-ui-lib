import { Component, Input } from '@angular/core';
import { NoncedDimensionDirective } from '@hmcts/opal-frontend-common/directives/nonced-dimension';

@Component({
  selector: 'opal-lib-custom-vertical-scroll-pane-outer-pane',
  imports: [NoncedDimensionDirective],
  templateUrl: './custom-vertical-scroll-pane-outer-pane.component.html',
})
export class CustomVerticalScrollPaneOuterPaneComponent {
  @Input({ required: false }) height: string = '100%';
}
