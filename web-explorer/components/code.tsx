import { Fragment } from "react";

/** Code or a command. When it does not fit, it breaks after "/" or before "." and never inside a word if it can. */
export function Code({ children, className }: { children: string; className?: string }) {
  return (
    <code className={className}>
      {children.split(/(?<=\/)(?!\/)|(?=\.\w)/).map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </code>
  );
}
