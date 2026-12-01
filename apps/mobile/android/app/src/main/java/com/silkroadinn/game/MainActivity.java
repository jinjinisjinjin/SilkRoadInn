package com.silkroadinn.game;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SaveVaultPlugin.class);
        registerPlugin(SecureSessionPlugin.class);
        super.onCreate(savedInstanceState);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) {
                    leaveActivity();
                    return;
                }
                // Match the browser's cancel behavior, so existing confirmation,
                // story and reward handlers retain ownership of their state.
                String dismissOverlay = "(function(){"
                    + "var dialogs=document.querySelectorAll('dialog[open]');"
                    + "if(dialogs.length){var active=document.activeElement;"
                    + "var top=active&&active.closest?active.closest('dialog[open]'):null;"
                    + "if(!top)top=dialogs[dialogs.length-1];"
                    + "if(top.dispatchEvent(new Event('cancel',{cancelable:true})))top.close();return true;}"
                    + "var settings=document.getElementById('audioSettingsPanel');"
                    + "if(settings&&!settings.hidden&&typeof closeAudioSettings==='function'){closeAudioSettings();return true;}"
                    + "return false;})()";
                getBridge().getWebView().evaluateJavascript(dismissOverlay, handled -> {
                    if (!"true".equals(handled)) leaveActivity();
                });
            }

            private void leaveActivity() {
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
