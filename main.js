// Entry point: load config, register slash commands, route interactions, log in.

import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';

import { createRequire } from 'node:module';

import { loadConfig } from './app/config.js';
import * as fvttView from './app/commands/fvttView.js';
import * as fvttSay from './app/commands/fvttSay.js';
import { handleRollInteraction } from './app/rollActions.js';

// session-manager is CommonJS; bridge it for the shutdown hook.
const require = createRequire(import.meta.url);
const sessions = require('./app/fvtt-api/session-manager.js');

// Registry of command modules. Add new commands here.
const COMMANDS = [fvttView, fvttSay];

// ---------------------------------------------------------------------------
// Build slash command definitions from each command module's `meta`.
// ---------------------------------------------------------------------------

/** Normalise a module's meta into a flat list of string options. */
function metaOptions(meta) {
  if (Array.isArray(meta.options)) return meta.options;
  if (meta.option) return [meta.option];
  return [];
}

function buildCommand(meta) {
  const builder = new SlashCommandBuilder()
    .setName(meta.name)
    .setDescription(meta.description);

  for (const opt of metaOptions(meta)) {
    builder.addStringOption((o) =>
      o.setName(opt.name).setDescription(opt.description).setRequired(!!opt.required),
    );
  }

  return builder.toJSON();
}

async function registerCommands(config) {
  const body = COMMANDS.map((cmd) => buildCommand(cmd.meta));
  const rest = new REST({ version: '10' }).setToken(config.DISCORD_TOKEN);

  if (config.GUILD_ID) {
    // Guild-scoped: updates are effectively instant.
    await rest.put(Routes.applicationGuildCommands(config.CLIENT_ID, config.GUILD_ID), { body });
    console.log(`Registered ${body.length} guild command(s) to ${config.GUILD_ID}.`);
  } else {
    // Global: may take up to ~1 hour to propagate.
    await rest.put(Routes.applicationCommands(config.CLIENT_ID), { body });
    console.log(`Registered ${body.length} global command(s).`);
  }
}

// ---------------------------------------------------------------------------
// Boot.
// ---------------------------------------------------------------------------

async function main() {
  const config = loadConfig();

  // Map command name -> module for fast interaction routing.
  const byName = new Map(COMMANDS.map((cmd) => [cmd.meta.name, cmd]));

  await registerCommands(config);

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  const ctx = { client, config };

  client.once('ready', () => {
    console.log(`Logged in as ${client.user.tag}.`);
  });

  client.on('interactionCreate', async (interaction) => {
    // Dice-roll controls under a character card (ability buttons + weapon/spell
    // select menus).
    if (interaction.isButton() || interaction.isStringSelectMenu()) {
      try {
        await handleRollInteraction(interaction, ctx);
      } catch (err) {
        console.error('Error handling roll interaction:', err);
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;
    const cmd = byName.get(interaction.commandName);
    if (!cmd) return;

    try {
      await cmd.execute(interaction, ctx);
    } catch (err) {
      console.error(`Error in /${interaction.commandName}:`, err);
      const msg = '執行指令時發生未預期的錯誤。';
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(msg).catch(() => {});
      } else {
        await interaction.reply({ content: msg, ephemeral: true }).catch(() => {});
      }
    }
  });

  // Close any headless FVTT browsers before exiting so they don't leak.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, async () => {
      console.log(`\n${signal} received, shutting down…`);
      await sessions.forceShutdownAll().catch(() => {});
      client.destroy();
      process.exit(0);
    });
  }

  await client.login(config.DISCORD_TOKEN);
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
