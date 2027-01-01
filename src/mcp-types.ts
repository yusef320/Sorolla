// Configuration lives in the desktop process. The renderer never receives a
// saved credential and tool discovery only happens after a user action.
export type MCPConfig = {
  id?: string
  name: string
  transport: 'http' | 'stdio'
  url?: string
  command?: string
  args?: string[]
  envKey?: string
  secret?: string
  approved?: boolean
}
export type MCPServer = Omit<MCPConfig, 'secret' | 'approved'> & {
  id: string
  hasSecret: boolean
}
export type MCPTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}
export type MCPResult = { text: string; isError: boolean }
export interface MCPClient {
  list(): Promise<MCPServer[]>
  save(config: MCPConfig): Promise<MCPServer>
  remove(id: string): Promise<void>
  tools(id: string): Promise<MCPTool[]>
  call(id: string, name: string, args: Record<string, unknown>): Promise<MCPResult>
}
