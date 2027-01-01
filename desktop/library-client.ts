import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { LibraryRequest, LibraryResult } from './library-worker'

type Reply<T extends LibraryRequest> = Extract<LibraryResult, { type: T['type'] }>

export function libraryClient(root: string) {
  let worker: Worker | undefined
  function start() {
    const next = new Worker(join(__dirname, 'library-worker.cjs'), { workerData: root })
    next.on('error', () => {
      if (worker === next) worker = undefined
    })
    next.once('exit', () => {
      if (worker === next) worker = undefined
    })
    return next
  }

  function dispatch<T extends LibraryRequest>(input: T) {
    const io = (worker ??= start())
    const { promise, resolve, reject } = Promise.withResolvers<Reply<T>>()
    // The response handler only needs the discriminator. Let the input
    // string be collected once postMessage has copied it to the worker.
    const { type } = input
    function finish() {
      io.off('message', receive)
      io.off('error', fail)
      io.off('exit', stopped)
      io.unref()
    }
    function fail(error: unknown) {
      finish()
      reject(error)
    }
    function stopped() {
      fail(Error('The library process stopped. Try again.'))
    }
    function receive(value: LibraryResult | { error: string }) {
      finish()
      if ('error' in value) reject(Error(value.error))
      else if (value.type !== type) reject(Error('Unexpected library response.'))
      else resolve(value as Reply<T>)
    }
    io.ref()
    io.once('message', receive)
    io.once('error', fail)
    io.once('exit', stopped)
    try {
      io.postMessage(input)
    } catch (error) {
      fail(error)
    }
    return promise
  }
  // Only one large JSON string in transit at a time. Never retry a failed
  // write implicitly. The next explicit request can start a fresh worker.
  let tail = Promise.resolve()
  return function request<T extends LibraryRequest>(input: T) {
    const result = tail.then(() => dispatch(input))
    tail = result.then(
      () => {},
      () => {},
    )
    return result
  }
}
