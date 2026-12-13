import { useRef, useState } from "react";

// The IME owns marked text. Never write a React value back into an active edit.
export default function Composer({
  vi,
  busy,
  submit,
  cancel,
  initial = "",
}: {
  vi: boolean;
  busy: boolean;
  submit: (text: string) => void;
  cancel: () => void;
  initial?: string;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const [empty, setEmpty] = useState(!initial.trim());
  const send = () => {
    const editor = field.current;
    if (!editor || composing.current || busy || !editor.value.trim()) return;
    const text = editor.value.normalize("NFC");
    editor.value = "";
    editor.style.height = "";
    setEmpty(true);
    submit(text);
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        ref={field}
        rows={1}
        defaultValue={initial}
        maxLength={3000}
        aria-label={vi ? "Tin nhắn" : "Message"}
        lang={vi ? "vi" : ""}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        autoCapitalize="off"
        placeholder={vi ? "Nhập tin nhắn…" : "Write a message…"}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={(e) => {
          composing.current = false;
          setEmpty(!e.currentTarget.value.trim());
        }}
        onInput={(e) => {
          const el = e.currentTarget;
          if (!composing.current) setEmpty(!el.value.trim());
          el.style.height = "auto";
          el.style.height = Math.min(104, el.scrollHeight + 2) + "px";
        }}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            composing.current ||
            event.nativeEvent.keyCode === 229
          )
            return;
          event.preventDefault();
          if (!event.repeat) send();
        }}
      />
      {busy ? (
        <button type="button" onClick={cancel}>
          {vi ? "Dừng" : "Stop"}
        </button>
      ) : (
        <button className="send" type="submit" disabled={empty}>
          {vi ? "Gửi" : "Send"}
        </button>
      )}
    </form>
  );
}
