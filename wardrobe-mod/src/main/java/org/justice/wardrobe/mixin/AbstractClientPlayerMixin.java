package org.justice.wardrobe.mixin;

import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.resources.PlayerSkin;
import org.justice.wardrobe.JusticeWardrobe;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Hands the wardrobe skin + cape to the vanilla renderer for the local player. */
@Mixin(AbstractClientPlayer.class)
public abstract class AbstractClientPlayerMixin {
    @Inject(method = "getSkin", at = @At("HEAD"), cancellable = true)
    private void justiceWardrobe$getSkin(CallbackInfoReturnable<PlayerSkin> cir) {
        PlayerSkin custom = JusticeWardrobe.skinFor(this);
        if (custom != null) {
            cir.setReturnValue(custom);
        }
    }
}
