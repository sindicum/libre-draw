import type { Messages } from '../types/messages';
import type { SetbackOperation } from '../types/operations';
import { MESSAGES_EN } from './messages';
import { addHover } from './hover';

export interface SetbackInputCallbacks {
  onSubmit(distance: number): void;
  onDistanceChange(distance: number): void;
  onAreaSubmit(area: number): void;
  onAreaChange(area: number): void;
  onOperationChange(operation: SetbackOperation): void;
}

const DEFAULT_DISTANCE_METERS = 10;
const DEFAULT_AREA_SQUARE_METERS = 100;

/** What the field's number is. */
type SetbackUnit = 'distance' | 'area';

/**
 * Inline distance or area input and operation choice used by setback mode.
 */
export class SetbackInput {
  private container: HTMLDivElement;
  private input: HTMLInputElement;
  private unitSelect: HTMLSelectElement;
  private operationSelect: HTMLSelectElement;
  private executeButton: HTMLButtonElement;
  private callbacks: SetbackInputCallbacks;
  private messages: Messages;
  private unit: SetbackUnit = 'distance';
  /** The last valid value of each unit. */
  private values: Record<SetbackUnit, string> = {
    distance: String(DEFAULT_DISTANCE_METERS),
    area: String(DEFAULT_AREA_SQUARE_METERS),
  };

  constructor(callbacks: SetbackInputCallbacks, messages: Messages = MESSAGES_EN) {
    this.callbacks = callbacks;
    this.messages = messages;

    this.container = document.createElement('div');
    this.container.className = 'libre-draw-setback-input';
    this.applyContainerStyles();

    this.input = document.createElement('input');
    this.input.type = 'number';
    this.input.min = '0.1';
    this.input.step = '0.1';
    this.input.value = String(DEFAULT_DISTANCE_METERS);
    this.input.setAttribute('aria-label', messages.setbackDistanceInput);
    this.applyInputStyles();

    this.unitSelect = createSelect(messages.setbackUnitInput, [
      ['distance', 'm'],
      ['area', 'm²'],
    ]);
    this.operationSelect = createSelect(messages.setbackOperationInput, [
      ['setback', messages.setbackOperationSetback],
      ['split', messages.setbackOperationSplit],
    ]);

    this.executeButton = document.createElement('button');
    this.executeButton.type = 'button';
    this.executeButton.textContent = messages.setbackExecute;
    this.executeButton.setAttribute('aria-label', messages.setbackExecuteLabel);
    this.applyButtonStyles();
    addHover(this.executeButton);

    // Two rows, so that the popup fits beside a two-column toolbar on a phone.
    this.container.appendChild(createRow(this.input, this.unitSelect));
    this.container.appendChild(createRow(this.operationSelect, this.executeButton));

    this.input.addEventListener('input', this.handleInput);
    this.input.addEventListener('keydown', this.handleKeyDown);
    this.unitSelect.addEventListener('change', this.handleUnitChange);
    this.operationSelect.addEventListener('change', this.handleOperationChange);
    this.executeButton.addEventListener('click', this.handleExecute);

    this.setVisible(false);
  }

  getElement(): HTMLDivElement {
    return this.container;
  }

  /**
   * Show a distance set elsewhere, switching the unit to meters. Does not run the callbacks: the caller
   * already holds the value, and echoing it back would loop.
   * @param meters - Distance in meters.
   */
  setDistance(meters: number): void {
    this.show('distance', String(meters));
  }

  /**
   * Show an area set elsewhere, switching the unit to square meters. Does
   * not run the callbacks.
   */
  setArea(squareMeters: number): void {
    this.show('area', String(squareMeters));
  }

  /** Show an operation chosen elsewhere. Does not run the callbacks. */
  setOperation(operation: SetbackOperation): void {
    this.operationSelect.value = operation;
  }

  setVisible(visible: boolean): void {
    this.container.style.display = visible ? 'inline-flex' : 'none';
  }

  /**
   * Set the popup position relative to the setback button.
   * @param side - 'left' to appear on the left, 'right' to appear on the right.
   */
  setPosition(side: 'left' | 'right'): void {
    if (side === 'left') {
      this.container.style.right = '100%';
      this.container.style.left = '';
      this.container.style.marginRight = '8px';
      this.container.style.marginLeft = '';
    } else {
      this.container.style.left = '100%';
      this.container.style.right = '';
      this.container.style.marginLeft = '8px';
      this.container.style.marginRight = '';
    }
  }

  destroy(): void {
    this.input.removeEventListener('input', this.handleInput);
    this.input.removeEventListener('keydown', this.handleKeyDown);
    this.unitSelect.removeEventListener('change', this.handleUnitChange);
    this.operationSelect.removeEventListener('change', this.handleOperationChange);
    this.executeButton.removeEventListener('click', this.handleExecute);
    this.container.remove();
  }

  /** Show a valid value in its unit. */
  private show(unit: SetbackUnit, value: string): void {
    this.unit = unit;
    this.values[unit] = value;
    this.unitSelect.value = unit;
    this.input.value = value;
    this.input.setAttribute(
      'aria-label',
      unit === 'area' ? this.messages.setbackAreaInput : this.messages.setbackDistanceInput
    );
  }

  private handleUnitChange = (): void => {
    const unit = this.unitSelect.value as SetbackUnit;
    this.show(unit, this.values[unit]);
    this.handleInput();
  };

  private handleInput = (): void => {
    const value = this.parseValue();
    if (value === null) return;
    this.values[this.unit] = this.input.value;
    if (this.unit === 'area') this.callbacks.onAreaChange(value);
    else this.callbacks.onDistanceChange(value);
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter') this.handleExecute();
  };

  private handleOperationChange = (): void => {
    this.callbacks.onOperationChange(this.operationSelect.value as SetbackOperation);
  };

  private handleExecute = (): void => {
    const value = this.parseValue();
    if (value === null) return;
    if (this.unit === 'area') this.callbacks.onAreaSubmit(value);
    else this.callbacks.onSubmit(value);
  };

  private parseValue(): number | null {
    const value = Number(this.input.value);
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }
    return value;
  }

  private applyContainerStyles(): void {
    const s = this.container.style;
    s.position = 'absolute';
    s.top = '0';
    s.display = 'inline-flex';
    s.flexDirection = 'column';
    s.gap = '6px';
    s.padding = '4px 6px';
    s.background = 'rgba(255, 255, 255, 0.95)';
    s.border = '1px solid #d0d7de';
    s.borderRadius = '4px';
    s.pointerEvents = 'auto';
    s.whiteSpace = 'nowrap';
  }

  private applyInputStyles(): void {
    const s = this.input.style;
    s.width = '64px';
    s.height = '44px';
    s.boxSizing = 'border-box';
    s.border = '1px solid #c8c8c8';
    s.borderRadius = '4px';
    s.padding = '0 6px';
    s.fontSize = '14px';
  }

  private applyButtonStyles(): void {
    const s = this.executeButton.style;
    // The toolbar's touch target size, as for the union execute button.
    s.minWidth = '44px';
    s.height = '44px';
    s.border = '1px solid #c8c8c8';
    s.borderRadius = '4px';
    s.background = '#fff';
    s.padding = '0 8px';
    s.cursor = 'pointer';
    s.fontSize = '14px';
  }
}

function createRow(...children: HTMLElement[]): HTMLDivElement {
  const row = document.createElement('div');
  row.style.display = 'flex';
  row.style.gap = '6px';
  for (const child of children) {
    child.style.flexGrow = '1';
    row.appendChild(child);
  }
  return row;
}

function createSelect(label: string, choices: [value: string, text: string][]): HTMLSelectElement {
  const select = document.createElement('select');
  select.setAttribute('aria-label', label);
  for (const [value, text] of choices) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  }
  const s = select.style;
  s.height = '44px';
  s.border = '1px solid #c8c8c8';
  s.borderRadius = '4px';
  s.background = '#fff';
  s.padding = '0 4px';
  s.fontSize = '14px';
  return select;
}
