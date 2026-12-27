import { useEffect, useEffectEvent, useState } from 'react';

function carriesFiles({ dataTransfer }: DragEvent) {
  return dataTransfer?.types.includes('Files') === true;
}

export function useFileDrop(onDrop: ((files: readonly File[]) => void) | null) {
  const [isOver, setIsOver] = useState(false);
  const accepts = onDrop !== null;
  const drop = useEffectEvent((files: readonly File[]) => {
    onDrop?.(files);
  });

  useEffect(() => {
    function over(event: DragEvent) {
      if (carriesFiles(event)) {
        event.preventDefault();
        if (event.dataTransfer !== null) {
          event.dataTransfer.dropEffect = accepts ? 'copy' : 'none';
        }
        setIsOver(accepts);
      }
    }
    function leave({ relatedTarget }: DragEvent) {
      if (relatedTarget === null) {
        setIsOver(false);
      }
    }
    function release(event: DragEvent) {
      if (carriesFiles(event)) {
        event.preventDefault();
        setIsOver(false);
        drop(Array.from(event.dataTransfer?.files ?? []));
      }
    }
    window.addEventListener('dragenter', over);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', release);
    return () => {
      window.removeEventListener('dragenter', over);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', release);
    };
  }, [accepts]);

  return isOver && accepts;
}
