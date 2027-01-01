import { useEffect, useState } from 'react'

const paintings = ['walk', 'port', 'terrace', 'sail', 'coast'] as const

// Keep the artwork still while typing, and resume the cycle after relaunch.
export function usePainting(initial?: (typeof paintings)[number]) {
  const key = 'sorolla.painting.design'
  const [index] = useState(
    () =>
      (paintings.indexOf(localStorage.getItem(key) as (typeof paintings)[number]) + 1) % paintings.length,
  )
  const [painting] = useState(initial ?? paintings[index])
  useEffect(() => {
    localStorage.setItem(key, painting)
  }, [key, painting])
  return painting
}
