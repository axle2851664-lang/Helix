import type { ActionDefinition, ParameterSpec } from '../actions/action.js';

/**
 * Victor's actions, described to a model that can call them.
 *
 * Mistral's API is OpenAI-compatible, so tools are JSON Schema under a
 * `function` wrapper. Nothing here is Mistral-specific; the shape is the one
 * every provider in `src/ai` already speaks, which is the point - the model
 * stays replaceable.
 *
 * The registry is the single source. An action that exists is callable and
 * an action that does not cannot be named, so there is no second list to
 * drift: `ActionDefinition` was written for this ("Referred to by the
 * planner", "One sentence for the planner") long before a planner existed.
 *
 * Two things are deliberately *not* here.
 *
 * **Permission and confirmation are not sent to the model.** It would be the
 * wrong place for them. The model does not decide whether the user is asked
 * before something is deleted - `ActionRunner` does, on every call, whoever
 * made it. Describing the rule in a tool schema would invite the belief that
 * a model that has read it is a model that will follow it.
 *
 * **Actions with no parameters still carry an empty object schema.** Some
 * providers reject a function with no `parameters` key, and an empty schema
 * is the difference between "takes nothing" and "unspecified".
 */

export interface ToolSchema {
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: {
      readonly type: 'object';
      readonly properties: Record<string, JsonSchema>;
      readonly required: readonly string[];
      readonly additionalProperties: false;
    };
  };
}

interface JsonSchema {
  type?: string;
  description?: string;
  enum?: readonly string[];
  items?: { type: string };
  minimum?: number;
  maximum?: number;
  maxLength?: number;
}

/**
 * Action ids are `group.verb`. A dot is not accepted in a function name by
 * every provider, so it travels as a double underscore and is restored on
 * the way back. Chosen over a single underscore because action ids already
 * contain none, so the mapping cannot collide.
 */
export function toToolName(actionId: string): string {
  return actionId.replace(/\./g, '__');
}

export function fromToolName(toolName: string): string {
  return toolName.replace(/__/g, '.');
}

function schemaFor(spec: ParameterSpec): JsonSchema {
  const base: JsonSchema = { description: spec.description };

  switch (spec.type) {
    case 'string':
      base.type = 'string';
      break;
    case 'number':
      base.type = 'number';
      break;
    case 'boolean':
      base.type = 'boolean';
      break;
    case 'string[]':
      base.type = 'array';
      base.items = { type: 'string' };
      break;
    case 'value':
      // Deliberately untyped: `value` means the action accepts any of the
      // supported scalar shapes, and narrowing it here would reject calls
      // that `validateParams` would have accepted.
      break;
  }

  if (spec.options) base.enum = spec.options;
  if (spec.min !== undefined) base.minimum = spec.min;
  if (spec.max !== undefined) base.maximum = spec.max;
  if (spec.maxLength !== undefined) base.maxLength = spec.maxLength;
  return base;
}

export function describeTool(action: ActionDefinition): ToolSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];

  for (const [name, spec] of Object.entries(action.parameters)) {
    properties[name] = schemaFor(spec);
    if (spec.required) required.push(name);
  }

  return {
    type: 'function',
    function: {
      name: toToolName(action.id),
      description: action.summary,
      parameters: { type: 'object', properties, required, additionalProperties: false },
    },
  };
}

export function describeTools(actions: readonly ActionDefinition[]): ToolSchema[] {
  return actions.filter((action) => action.internal !== true).map(describeTool);
}
