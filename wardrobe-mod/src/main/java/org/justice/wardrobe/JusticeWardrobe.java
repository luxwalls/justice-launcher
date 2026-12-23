package org.justice.wardrobe;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.mojang.blaze3d.platform.NativeImage;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.client.resources.PlayerSkin;
import net.minecraft.resources.ResourceLocation;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Justice Wardrobe: shows the cape and skin that the player picked in Justice
 * Launcher. It reads these files from the instance folder (the game folder):
 *
 *   config/justice-wardrobe.json   { enabled, skin, cape, slim, capeId }
 *   justice-wardrobe/skin.png      64x64 skin
 *   justice-wardrobe/cape.png      64x32 cape
 *
 * The skin is applied to the local player, so it also works offline and in
 * singleplayer worlds.
 */
public class JusticeWardrobe implements ClientModInitializer {
    public static final String NAMESPACE = "justice_wardrobe";

    private static boolean triedLoad = false;
    private static boolean enabled = false;
    private static boolean slim = false;
    private static ResourceLocation skinTexture;
    private static ResourceLocation capeTexture;
    private static PlayerSkin customSkin;

    @Override
    public void onInitializeClient() {
        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            if (!triedLoad) {
                triedLoad = true;
                load(client);
            }
        });
    }

    private static Path gameDir() {
        return Minecraft.getInstance().gameDirectory.toPath();
    }

    private static void load(Minecraft client) {
        try {
            Path cfgPath = gameDir().resolve("config").resolve("justice-wardrobe.json");
            if (!Files.exists(cfgPath)) {
                return;
            }
            JsonObject cfg = new Gson().fromJson(Files.readString(cfgPath), JsonObject.class);
            if (cfg == null || !cfg.has("enabled") || !cfg.get("enabled").getAsBoolean()) {
                return;
            }
            slim = cfg.has("slim") && cfg.get("slim").getAsBoolean();
            if (cfg.has("skin") && !cfg.get("skin").isJsonNull()) {
                skinTexture = register(client, cfg.get("skin").getAsString(), "skin");
            }
            if (cfg.has("cape") && !cfg.get("cape").isJsonNull()) {
                capeTexture = register(client, cfg.get("cape").getAsString(), "cape");
            }
            if (skinTexture == null && capeTexture == null) {
                return;
            }
            PlayerSkin.Model model = slim ? PlayerSkin.Model.SLIM : PlayerSkin.Model.WIDE;
            ResourceLocation base = skinTexture != null
                    ? skinTexture
                    : ResourceLocation.fromNamespaceAndPath(NAMESPACE, "skin");
            customSkin = new PlayerSkin(base, null, capeTexture, null, model, false);
            enabled = true;
            System.out.println("[JusticeWardrobe] Wardrobe loaded (cape: "
                    + (capeTexture != null) + ", skin: " + (skinTexture != null) + ")");
        } catch (Exception e) {
            System.out.println("[JusticeWardrobe] Could not load the wardrobe: " + e);
        }
    }

    private static ResourceLocation register(Minecraft client, String relative, String name) {
        try {
            Path root = gameDir().normalize();
            Path file = root.resolve(relative).normalize();
            if (!file.startsWith(root) || !Files.exists(file)) {
                return null;
            }
            NativeImage image;
            try (InputStream in = Files.newInputStream(file)) {
                image = NativeImage.read(in);
            }
            ResourceLocation id = ResourceLocation.fromNamespaceAndPath(NAMESPACE, name);
            client.getTextureManager().register(id, new DynamicTexture(image));
            return id;
        } catch (Exception e) {
            System.out.println("[JusticeWardrobe] Could not load " + relative + ": " + e);
            return null;
        }
    }

    /** The wardrobe skin for the local player, or null for every other player. */
    public static PlayerSkin skinFor(Object player) {
        if (!enabled || customSkin == null) {
            return null;
        }
        return player == Minecraft.getInstance().player ? customSkin : null;
    }
}
