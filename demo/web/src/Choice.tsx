import { useId } from 'react';

interface Option<K extends string> {
  readonly key: K;
  readonly name: string;
  readonly note?: string;
}

interface Props<K extends string> {
  readonly legend: string;
  readonly options: readonly Option<K>[];
  readonly value: string | undefined;
  readonly disabled?: boolean;
  readonly onChange: (key: K) => void;
}

export function Choice<K extends string>({ legend, options, value, disabled, onChange }: Props<K>) {
  const group = useId();
  return (
    <fieldset disabled={disabled}>
      <legend>{legend}</legend>
      <div className="options">
        {options.map(({ key, name, note }) => (
          <label key={key}>
            <input type="radio" name={group} checked={key === value} onChange={() => onChange(key)} />
            <span>
              <b>{name}</b>
              {note}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
