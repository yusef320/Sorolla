import { evaluate, Unavailable } from './host'
import type { DCInput, DCIssue } from './runtime'
import { dc, isComponent, parseSource, splice } from './source'

export const isDesignComponent = (path: string, source: string) =>
  isComponent(path) && !!parseSource(source).root && !/<deck-stage\b|["']deck-stage["']/i.test(source)

/** Draw one still in the sandbox. If its logic can't run, draw its template
 *  with the declared defaults instead. That path never executes a script. */
export async function draw(input: DCInput): Promise<{ html: string; issues: DCIssue[]; failed?: string }> {
  try {
    return await evaluate(input)
  } catch (error) {
    const files = Object.fromEntries(
      Object.entries(input.files).map(([path, { source, ids }]) => {
        const code = parseSource(source).script?.kids[0]
        return [
          path,
          { source: code ? splice(source, [{ start: code.start, end: code.end, text: '' }]) : source, ids },
        ]
      }),
    )
    const still = await dc.still({ ...input, files })
    return {
      ...still,
      failed:
        error instanceof Unavailable
          ? 'Its script could not run here, so this is a static copy of its default state.'
          : (error as Error).message,
    }
  }
}
