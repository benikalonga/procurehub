import { procurementCommands } from '../domain/procurement';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...procurementCommands,
};
