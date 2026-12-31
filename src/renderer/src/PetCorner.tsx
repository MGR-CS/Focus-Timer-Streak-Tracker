import { useState } from 'react';
import { isPetName, MAX_PET_NAME } from '../../core/pet/pet.js';
import type { CommandResult, PetView } from '../../core/types.js';
import { petText } from './petLook.js';

interface Props {
  readonly pet: PetView | null;
  readonly run: (command: Promise<CommandResult>) => Promise<boolean>;
}

/** The dog's name, or its dates, and the form for adopting or renaming one. */
export function PetCorner({ pet, run }: Props) {
  const [name, setName] = useState<string | null>(null);
  const alive = pet !== null && pet.health !== 'dead';
  const text = pet && petText(pet);

  const submit = async (): Promise<void> => {
    if (name === null || !isPetName(name)) return;
    const { adoptPet, renamePet } = window.focusTimer;
    if (await run(alive ? renamePet(name) : adoptPet(name))) setName(null);
  };

  if (name !== null) {
    return (
      <form
        className="pet-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label>
          <span>Name</span>
          <input type="text" autoFocus maxLength={MAX_PET_NAME} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="submit" className="primary" disabled={!isPetName(name)}>
          {alive ? 'Rename' : 'Adopt'}
        </button>
        <button type="button" onClick={() => setName(null)}>
          Not now
        </button>
      </form>
    );
  }
  return (
    <>
      {text !== null && alive && (
        <button type="button" className="pet-name" title={text.hint} onClick={() => setName(pet.name)}>
          {text.label}
        </button>
      )}
      {text !== null && !alive && (
        <p className="pet-name">
          {text.label}
          {'\n'}
          {text.hint}
        </p>
      )}
      {!alive && (
        <button type="button" className="adopt" onClick={() => setName('')}>
          Adopt a dog
        </button>
      )}
    </>
  );
}
