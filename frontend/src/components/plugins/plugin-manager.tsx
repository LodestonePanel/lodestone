"use client";

import { InstalledPlugins } from "@/components/plugins/installed-plugins";
import { PluginInstaller } from "@/components/plugins/plugin-installer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ServerSoftware } from "@/lib/types";

/** Installer / Installed tabs for a single Minecraft server. */
export function PluginManager({
  serverId,
  serverSoftware,
  minecraftVersion,
}: {
  serverId: number;
  serverSoftware: ServerSoftware;
  minecraftVersion?: string;
}) {
  return (
    <div className="min-w-0">
      <Tabs defaultValue="installer">
        <TabsList aria-label="Plugin sections">
          <TabsTrigger value="installer">Installer</TabsTrigger>
          <TabsTrigger value="installed">Installed</TabsTrigger>
        </TabsList>
        <TabsContent value="installer" className="mt-4">
          <PluginInstaller
            serverId={serverId}
            serverSoftware={serverSoftware}
            minecraftVersion={minecraftVersion}
          />
        </TabsContent>
        <TabsContent value="installed" className="mt-4">
          <InstalledPlugins serverId={serverId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
