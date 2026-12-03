export type Output = { write(text: string): unknown };

export type Io = {
  cwd: string;
  stdin: AsyncIterable<Buffer | string>;
  stdout: Output;
  stderr: Output;
};

export function print(io: Io, text: string): void {
  io.stdout.write(`${text}\n`);
}
