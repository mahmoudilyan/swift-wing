import { useState } from 'react';
import { notListed } from '../lists/companies/chip-choices.ts';

export function useTypedCountry() {
  const [text, setText] = useState('');
  const [refusedText, setRefusedText] = useState('');
  const isLeft = text.trim() !== '';
  return {
    error: isLeft && text === refusedText ? notListed : undefined,
    isLeft,
    onType: setText,
    refuse: () => {
      setRefusedText(text);
    },
  };
}

export type TypedCountry = ReturnType<typeof useTypedCountry>;
