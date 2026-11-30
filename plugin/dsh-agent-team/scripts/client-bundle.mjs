import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)

// Declarative allowlist of client sub-modules inlined into `lib/client.js` in topological order.
// Every listed export is stripped to a local declaration inside the bundle factory, and every
// remaining `import` / `export` statement fails the build so unapproved dependencies can never
// slip into the browser bundle.
export const CLIENT_MODULES = Object.freeze([
  {
    file: 'src/draft-editor-state.js',
    importPath: './draft-editor-state.js',
    label: 'client',
    exports: ['createDraftEditor', 'reduceDraftEditor'],
  },
  {
    file: 'src/draft-editor.js',
    importPath: './draft-editor.js',
    label: 'draft editor',
    exports: ['draftFieldDiff', 'draftFieldProjection', 'draftContextOptions', 'recordDraftOperation', 'createDraftWorkbench'],
  },
  {
    file: 'src/role-binding-form.js',
    importPath: './role-binding-form.js',
    label: 'role binding',
    exports: ['roleBindingPreview', 'rootOperationUncertain', 'roleCandidatePending', 'bindingReceiptMatches', 'renderRoleBindingForm', 'missingOperationRecord'],
  },
  {
    file: 'src/session-picker.js',
    importPath: './session-picker.js',
    label: 'session picker',
    exports: ['sessionPickerErrorText', 'sessionPickerReason', 'sessionPickerData', 'renderSessionPicker'],
  },
  {
    file: 'src/dispatch-form.js',
    importPath: './dispatch-form.js',
    label: 'dispatch form',
    exports: ['async dispatchTextHash', 'dispatchTaskOptions', 'dispatchBusinessReview', 'dispatchDimensions', 'createDispatchWorkbench'],
  },
  {
    file: 'src/org-binding-form.js',
    importPath: './org-binding-form.js',
    label: 'org binding',
    exports: ['workbenchApiError', 'orgBindingPreview', 'createOrgBindingWorkbench'],
  },
  {
    file: 'src/member-topology.js',
    importPath: './member-topology.js',
    label: 'member topology',
    exports: ['buildMemberTopology', 'buildIdentifiedOrgTree'],
  },
  {
    file: 'src/topology-panel.js',
    importPath: './topology-panel.js',
    label: 'topology panel',
    exports: ['createTopologyPanel'],
  },
  {
    file: 'src/task-tree.js',
    importPath: './task-tree.js',
    label: 'task tree',
    exports: ['buildTaskDependencyTree'],
  },
  {
    file: 'src/batch-draft.js',
    importPath: './batch-draft.js',
    label: 'batch draft',
    exports: ['batchDraftText', 'batchDraftTemplate', 'batchDraftParse', 'batchDraftState', 'nextBatchDraft', 'applyBatchDraftResult', 'batchDraftKey'],
  },
  {
    file: 'src/batch-board-panel.js',
    importPath: './batch-board-panel.js',
    label: 'batch board panel',
    exports: ['createBatchBoardPanel'],
  },
  {
    file: 'src/p0-workbench-panel.js',
    importPath: './p0-workbench-panel.js',
    label: 'p0 workbench panel',
    exports: ['createP0WorkbenchPanel'],
  },
  {
    file: 'src/model-dispatch-panel.js',
    importPath: './model-dispatch-panel.js',
    label: 'model dispatch panel',
    exports: ['createModelDispatchPanel'],
  },
  {
    file: 'src/recovery-center-panel.js',
    importPath: './recovery-center-panel.js',
    label: 'recovery center panel',
    exports: ['createRecoveryCenterPanel'],
  },
])

export const CLIENT_MODULE_FILES = Object.freeze([
  'src/client.js',
  ...CLIENT_MODULES.map(entry => entry.file),
  'scripts/client-bundle.mjs',
])

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function replaceOnce(source, pattern, replacement, label) {
  const matches = source.match(new RegExp(pattern.source, 'gm'))
  if (matches?.length !== 1) throw new Error(`Expected exactly one ${label}`)
  return source.replace(pattern, replacement)
}

export function readClientSource() {
  const chunks = []
  let client = readFileSync(new URL('src/client.js', root), 'utf8')

  for (const mod of CLIENT_MODULES) {
    let source = readFileSync(new URL(mod.file, root), 'utf8')
    for (const spec of mod.exports) {
      const isAsync = spec.startsWith('async ')
      const name = isAsync ? spec.slice(6) : spec
      const pattern = isAsync
        ? new RegExp(`^export async function ${escapeRegex(name)}\\b`, 'm')
        : new RegExp(`^export function ${escapeRegex(name)}\\b`, 'm')
      const replacement = isAsync ? `async function ${name}` : `function ${name}`
      source = replaceOnce(source, pattern, replacement, `${name} export`)
    }
    if (/^\s*(?:import|export)\s/m.test(source)) {
      throw new Error(`Unsupported ${mod.label} dependency`)
    }
    const importLine = new RegExp(`^import\\s+\\{[^}]+\\}\\s+from\\s+'${escapeRegex(mod.importPath)}'\\r?\\n`, 'm')
    client = replaceOnce(client, importLine, '', `${mod.label} import`)
    chunks.push(source)
  }

  if (/^\s*import\s/m.test(client) || /^\s*export\s(?!function buildClient\b)/m.test(client)) {
    throw new Error('Unsupported client dependency')
  }
  if ((client.match(/^export function buildClient\b/gm) || []).length !== 1) {
    throw new Error('Missing client factory')
  }
  chunks.push(client)
  return chunks.join('\n')
}

export function clientBundle() {
  return `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${readClientSource().replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
}
