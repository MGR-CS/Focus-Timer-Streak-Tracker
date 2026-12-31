import { useRef } from 'react';
import type { CommandResult } from '../../core/types.js';

interface Props {
  readonly name: string;
  readonly run: (command: Promise<CommandResult>) => Promise<boolean>;
}

/** Puts the dog up for adoption, after asking once more. */
export function GiveUpPet({ name, run }: Props) {
  const popup = useRef<HTMLDialogElement>(null);
  const close = (): void => popup.current?.close();

  return (
    <div className="give-up">
      <button type="button" onClick={() => popup.current?.showModal()}>
        Put {name} up for adoption
      </button>
      <dialog ref={popup} className="popup" aria-labelledby="give-up-title">
        <h2 id="give-up-title">Put {name} up for adoption?</h2>
        <p>Are you sure? You will not see {name} again.</p>
        <div className="controls">
          <button type="button" className="primary" autoFocus onClick={close}>
            Keep {name}
          </button>
          <button
            type="button"
            onClick={() => {
              close();
              void run(window.focusTimer.giveUpPet());
            }}
          >
            Say goodbye
          </button>
        </div>
      </dialog>
    </div>
  );
}
