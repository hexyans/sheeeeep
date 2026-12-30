import type {
  ButtonHTMLAttributes,
  ComponentChildren,
  ComponentProps,
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TargetedEvent,
} from 'preact';
import { useRef } from 'preact/hooks';
import Sheep from '../../site/sheep.svg';
import { Icon } from './icons.tsx';

export { Icon };
type IconName = ComponentProps<typeof Icon>['name'];

export function BrandMark() {
  return (
    <span class="brand-mark" aria-hidden="true">
      <Sheep />
    </span>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'plain' | 'link' | 'segment' | 'icon';
  icon?: IconName;
  endIcon?: IconName;
};

export function Button({
  variant = 'plain',
  class: extra,
  type = 'button',
  icon,
  endIcon,
  children,
  ...props
}: ButtonProps) {
  return (
    <button type={type} class={`button ${variant}${extra ? ' ' + extra : ''}`} {...props}>
      {icon && <Icon name={icon} />}
      {children}
      {endIcon && <Icon name={endIcon} />}
    </button>
  );
}

type IconButtonProps = Omit<ButtonProps, 'variant' | 'children'> & {
  label: string;
  icon: IconName;
};

export function IconButton({ label, ...props }: IconButtonProps) {
  return <Button variant="icon" aria-label={label} title={label} {...props} />;
}

export function ProgressBar({ label, value, max }: { label: string; value: number; max: number }) {
  return <progress aria-label={label} value={value} max={max} />;
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children?: ComponentChildren;
}) {
  return (
    <div class="empty">
      <Icon name={icon} />
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export function Field({
  label,
  id,
  action,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  id: string;
  action?: ComponentChildren;
}) {
  const control = <Input id={id} {...input} />;
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {action ? (
        <div class="field-action">
          {control}
          {action}
        </div>
      ) : (
        control
      )}
    </div>
  );
}

export function ControlRow({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <label class="row">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input class="control" {...props} />;
}

// Chromium can match :focus-visible on a native select even after a mouse click.
function updateSelectFocus(event: TargetedEvent<HTMLLabelElement>) {
  event.currentTarget.toggleAttribute('data-pointer', event.type === 'pointerdown');
}

export function Select({
  icon,
  title,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { icon?: IconName }) {
  if (!icon) return <select class="control" title={title} {...props} />;
  return (
    <label
      class="icon-select"
      title={title}
      onPointerDown={updateSelectFocus}
      onKeyDown={updateSelectFocus}
      onFocusOut={updateSelectFocus}
    >
      <Icon name={icon} />
      <select {...props} />
    </label>
  );
}

type ToggleProps = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

export function Checkbox({ label, checked, onChange }: ToggleProps) {
  return (
    <label class="checkbox">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      {label}
    </label>
  );
}

export function Switch({ label, checked, onChange }: ToggleProps) {
  return (
    <ControlRow label={label}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
    </ControlRow>
  );
}

export function SearchField({
  label,
  value,
  onChange,
  count,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  count?: number;
}) {
  const search = useRef<HTMLInputElement>(null);
  return (
    <div class="search">
      <Icon name="search" />
      <input
        ref={search}
        type="text"
        value={value}
        aria-label={label}
        placeholder={label}
        onInput={(e) => onChange(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.isComposing) onChange('');
        }}
      />
      {count !== undefined && <span class="hits">{count} 项</span>}
      {value && (
        <IconButton
          icon="close"
          label="清除搜索"
          onClick={() => {
            onChange('');
            search.current?.focus();
          }}
        />
      )}
    </div>
  );
}
