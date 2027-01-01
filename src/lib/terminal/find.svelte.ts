/** Asks a terminal's find bar to take the keyboard, shown already or about to be. */
export class Find {
  /** A new object on every call, so that asking twice for the same text is seen. */
  request = $state.raw<{ text?: string }>({});

  open(text?: string) {
    this.request = { text };
  }
}
