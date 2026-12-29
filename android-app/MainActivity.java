// Copied over the generated Capacitor activity by .github/workflows/build-apk.yml.
package com.houhoudz.tekhyat;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;

import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Full screen for a game: no status bar, no navigation buttons, and "back" pauses instead of leaving. */
public class MainActivity extends BridgeActivity {
    private Lan lan;
    private boolean lanPaused;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // window.TkLan in the game: players on the same Wi-Fi (game/lan.js)
        lan = new Lan(getApplicationContext());
        getBridge().getWebView().addJavascriptInterface(lan, "TkLan");
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                hideSystemBars();
                getBridge().getWebView().evaluateJavascript("window.__tekhyat && window.__tekhyat.game.pause()", null);
            }
        });
        hideSystemBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        hideSystemBars();
        if (lanPaused) {
            lanPaused = false;
            lan.start();
        }
    }

    // nothing is sent or received while the game is in the background
    @Override
    public void onPause() {
        if (lan != null && lan.running()) {
            lanPaused = true;
            lan.stop();
        }
        super.onPause();
    }

    // Android brings the bars back after dialogs, the notification shade, app switching...
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.systemBars());
    }

    /** Small text messages broadcast on the local network. It never talks to the internet. */
    public static class Lan {
        private static final int PORT = 47823;
        private static final int LIMIT = 600;

        private final Context context;
        private final ConcurrentLinkedQueue<String> inbox = new ConcurrentLinkedQueue<>();
        private final ExecutorService sender = Executors.newSingleThreadExecutor();
        private volatile DatagramSocket socket;
        private WifiManager.MulticastLock lock;
        private List<InetAddress> targets = new ArrayList<>();
        private long targetsAt;

        Lan(Context context) {
            this.context = context;
        }

        @JavascriptInterface
        public synchronized boolean start() {
            if (socket != null) return true;
            try {
                WifiManager wifi = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
                lock = wifi.createMulticastLock("tekhyat");
                lock.setReferenceCounted(false);
                lock.acquire(); // some phones drop broadcast packets without it
            } catch (Exception e) {
                lock = null;
            }
            try {
                final DatagramSocket s = new DatagramSocket(null);
                s.setReuseAddress(true);
                s.setBroadcast(true);
                s.bind(new InetSocketAddress(PORT));
                socket = s;
                new Thread(() -> receive(s), "tekhyat-lan").start();
                return true;
            } catch (Exception e) {
                stop();
                return false;
            }
        }

        @JavascriptInterface
        public synchronized void stop() {
            final DatagramSocket s = socket;
            socket = null;
            // close after the messages already queued (the goodbye) have left
            if (s != null) sender.execute(s::close);
            if (lock != null && lock.isHeld()) lock.release();
            lock = null;
            inbox.clear();
        }

        synchronized boolean running() {
            return socket != null;
        }

        @JavascriptInterface
        public void send(String message) {
            final DatagramSocket s = socket;
            if (s == null || message == null) return;
            final byte[] data = message.getBytes(StandardCharsets.UTF_8);
            if (data.length > LIMIT) return;
            sender.execute(() -> {
                for (InetAddress address : targets()) {
                    try {
                        s.send(new DatagramPacket(data, data.length, address, PORT));
                    } catch (Exception ignored) {
                        // that network is gone; the others still work
                    }
                }
            });
        }

        /** Everything received since the last call, as a JSON array of strings. */
        @JavascriptInterface
        public String poll() {
            JSONArray out = new JSONArray();
            for (String m = inbox.poll(); m != null; m = inbox.poll()) out.put(m);
            return out.toString();
        }

        private void receive(DatagramSocket s) {
            byte[] buffer = new byte[LIMIT];
            while (!s.isClosed()) {
                try {
                    DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                    s.receive(packet);
                    if (inbox.size() < 200) inbox.add(new String(buffer, 0, packet.getLength(), StandardCharsets.UTF_8));
                } catch (Exception e) {
                    if (s.isClosed()) return;
                }
            }
        }

        // the broadcast address of every network the phone is on, including its own hotspot
        private List<InetAddress> targets() {
            long now = System.currentTimeMillis();
            if (now - targetsAt < 5000) return targets;
            targetsAt = now;
            List<InetAddress> found = new ArrayList<>();
            try {
                for (NetworkInterface net : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!net.isUp() || net.isLoopback()) continue;
                    for (InterfaceAddress address : net.getInterfaceAddresses()) {
                        if (address.getBroadcast() != null) found.add(address.getBroadcast());
                    }
                }
                if (found.isEmpty()) found.add(InetAddress.getByName("255.255.255.255"));
            } catch (Exception ignored) {
                // keep whatever was found
            }
            targets = found;
            return found;
        }
    }
}
