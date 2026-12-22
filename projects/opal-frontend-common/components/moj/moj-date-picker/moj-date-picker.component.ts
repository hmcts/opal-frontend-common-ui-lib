import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  ErrorHandler,
  Input,
  OnInit,
  OnDestroy,
  Output,
  afterNextRender,
  inject,
} from '@angular/core';
import { FormControl, AbstractControl, ReactiveFormsModule } from '@angular/forms';
import { DateService } from '@hmcts/opal-frontend-common/services/date-service';
import { addGdsBodyClass } from '@hmcts/opal-frontend-common/components/govuk/helpers';

@Component({
  selector: 'opal-lib-moj-date-picker',
  imports: [ReactiveFormsModule],
  templateUrl: './moj-date-picker.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MojDatePickerComponent implements OnInit, OnDestroy {
  private readonly dateService = inject(DateService);
  private readonly errorHandler = inject(ErrorHandler);
  private _control!: FormControl;
  private readonly nextRenderRef: ReturnType<typeof afterNextRender>;
  private isDestroyed = false;

  public disabledDatesConcatenated!: string;

  @Input({ required: true }) labelText!: string;
  @Input({ required: false }) labelClasses!: string;
  @Input({ required: false }) hintText!: string;
  @Input({ required: true }) inputId!: string;
  @Input({ required: true }) inputName!: string;
  @Input({ required: false }) inputClasses!: string;
  @Input({ required: false }) minDate!: string;
  @Input({ required: false }) maxDate!: string;
  @Input({ required: false }) disabledDates!: string[];
  @Input({ required: false }) disabledDays!: string;
  @Input({ required: false }) errors: string | null = null;
  @Input({ required: false }) autoComplete: boolean = false;
  @Input({ required: false }) autoCompleteValue: string | null = null;
  @Output() dateChange = new EventEmitter<string>();

  @Input({ required: true }) set control(abstractControl: AbstractControl) {
    // Form controls are passed in as abstract controls, we need to re-cast it.
    this._control = abstractControl as FormControl;
  }

  get getControl() {
    return this._control;
  }

  get describedBy(): string | null {
    const ids: string[] = [];

    if (this.hintText) {
      ids.push(`${this.inputId}-hint`);
    }

    if (this.errors) {
      ids.push(`${this.inputId}-error-message`);
    }

    return ids.length ? ids.join(' ') : null;
  }

  constructor() {
    this.nextRenderRef = afterNextRender(() => {
      this.handleAfterNextRender();
    });
  }

  /**
   * Runs the post-render date picker setup unless the component has already been destroyed.
   */
  private handleAfterNextRender(): void {
    if (this.isDestroyed) return;

    // Only trigger the render of the component in the browser
    this.configureDatePicker();
  }

  /**
   * Retrieves the disabled dates and concatenates them into a single string.
   */
  private concatenateDisabledDates(): void {
    this.disabledDatesConcatenated = this.disabledDates ? this.disabledDates.join(' ') : '';
  }

  /**
   * Dynamically imports the Ministry of Justice frontend date picker module.
   *
   * @returns A promise that resolves to the imported module containing all MOJ components.
   * @private
   */
  private loadDatePickerModule(): Promise<typeof import('@ministryofjustice/frontend/moj/all.mjs')> {
    return import('@ministryofjustice/frontend/moj/all.mjs');
  }

  /**
   * Sets the date value and emits the updated value through the `dateChange` event.
   *
   * @param value - The new date value to set.
   */
  protected setDateValue(value: string) {
    const parsedDate = this.dateService.getFromFormat(value, 'd/M/yyyy');
    if (parsedDate.isValid) {
      const formattedDate = parsedDate.toFormat('dd/MM/yyyy'); // Formats with leading zeros
      this.dateChange.emit(formattedDate);
    } else {
      this.dateChange.emit(value);
    }
  }

  /**
   * Configures the date picker functionality using the moj library.
   */
  public configureDatePicker(): void {
    if (this.isDestroyed) return;

    this.loadDatePickerModule()
      .then((datePicker) => {
        if (this.isDestroyed) return;

        addGdsBodyClass();
        datePicker.initAll();
      })
      .catch((error: unknown) => this.errorHandler.handleError(error));
  }

  public ngOnInit(): void {
    this.concatenateDisabledDates();
  }

  public ngOnDestroy(): void {
    this.isDestroyed = true;
    this.nextRenderRef.destroy();
  }
}
