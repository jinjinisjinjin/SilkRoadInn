package com.silkroadinn.game;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "SecureSession")
public class SecureSessionPlugin extends Plugin {
    private static final String ALIAS = "silkroad_cloud_session_aes_v1";
    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("silkroad_cloud_session_v1", 0);
    }
    private String namespace(PluginCall call) throws Exception {
        String value = call.getString("namespace");
        if (value == null || !value.matches("[a-zA-Z0-9_-]{1,100}")) throw new Exception("Invalid namespace");
        return value;
    }
    private String slot(String namespace) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(namespace.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(bytes, Base64.NO_WRAP | Base64.URL_SAFE);
    }
    private SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        if (!create) throw new Exception("Session key unavailable");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build());
        return generator.generateKey();
    }
    @PluginMethod public synchronized void get(PluginCall call) {
        try {
            String namespace = namespace(call), value = preferences().getString(slot(namespace), null);
            JSObject result = new JSObject();
            if (value == null) { result.put("value", JSObject.NULL); call.resolve(result); return; }
            String[] parts = value.split(":", -1);
            if (parts.length != 3 || !parts[0].equals("1")) throw new Exception("Invalid session");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Base64.decode(parts[1], Base64.NO_WRAP)));
            cipher.updateAAD(namespace.getBytes(StandardCharsets.UTF_8));
            result.put("value", new String(cipher.doFinal(Base64.decode(parts[2], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            call.resolve(result);
        } catch (Exception error) { call.reject("Session could not be read", "SESSION_UNREADABLE"); }
    }
    @PluginMethod public synchronized void put(PluginCall call) {
        try {
            String namespace = namespace(call), payload = call.getString("value");
            if (payload == null || payload.getBytes(StandardCharsets.UTF_8).length > 32768) throw new Exception("Invalid session");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            cipher.updateAAD(namespace.getBytes(StandardCharsets.UTF_8));
            String serialized = "1:" + Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":"
                + Base64.encodeToString(cipher.doFinal(payload.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            if (!preferences().edit().putString(slot(namespace), serialized).commit()) throw new Exception("Session write failed");
            call.resolve();
        } catch (Exception error) { call.reject("Session could not be saved", "SESSION_UNWRITABLE"); }
    }
    @PluginMethod public synchronized void remove(PluginCall call) {
        try {
            if (!preferences().edit().remove(slot(namespace(call))).commit()) throw new Exception("Session clear failed");
            call.resolve();
        } catch (Exception error) { call.reject("Session could not be cleared", "SESSION_UNWRITABLE"); }
    }
}
