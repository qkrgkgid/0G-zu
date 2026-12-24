package kr.daycenter.sms;

import android.app.*;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.nio.charset.StandardCharsets;
import android.util.Base64;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.widget.*;
import android.telephony.SmsManager;
import android.view.WindowManager;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;

// Session credentials stay in memory. No contact list or sent-message history is stored here.
// Texts that arrive from 010 numbers are forwarded to the server, which keeps only
// replies from registered workers. Nothing is deleted from the phone's inbox.
public class Gateway extends Activity {
    EditText host, code;
    Button toggle;
    TextView status;
    Handler ui = new Handler(Looper.getMainLooper());
    volatile boolean active;
    Thread worker;
    int sent, forwarded;
    long lastInbox = -1, failedInbox = -1;
    int inboxFailures;
    String origin, token;
    boolean askedRead;
    static final String ALIAS = "kr.daycenter.sms.v1";
    String fingerprint;
    KeyStore keys;

    void loadKey() throws Exception {
        keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(ALIAS)) return;
        KeyPairGenerator generator = KeyPairGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore");
        generator.initialize(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .build());
        generator.generateKeyPair();
    }

    byte[] envelope(String path, JSONObject body) throws Exception {
        if (path.equals("pair")) {
            byte[] key = keys.getCertificate(ALIAS).getPublicKey().getEncoded();
            body.put("key", Base64.encodeToString(key, Base64.NO_WRAP));
        }
        body.put("nonce", UUID.randomUUID().toString());
        body.put("time", System.currentTimeMillis());
        String payload = body.toString();
        String message = "daycenter-v1\n" + path + "\n" + (token == null ? "" : token) + "\n" + payload;
        Signature signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign((PrivateKey)keys.getKey(ALIAS,null));
        signer.update(message.getBytes(StandardCharsets.UTF_8));
        return new JSONObject().put("payload", payload)
            .put("signature", Base64.encodeToString(signer.sign(), Base64.NO_WRAP))
            .toString().getBytes(StandardCharsets.UTF_8);
    }

    public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(48,160,48,100);
        TextView title = new TextView(this);
        title.setText("일터  /  센터 발송폰");
        title.setTextSize(24);
        box.addView(title);
        host = new EditText(this);
        host.setHint("https://센터 서버 주소");
        host.setSingleLine();
        box.addView(host);
        code = new EditText(this);
        code.setHint("관리 웹의 일회용 연결 코드");
        code.setInputType(18);
        box.addView(code);
        toggle = new Button(this);
        toggle.setText("연결하고 대기 문자 자동 발송");
        toggle.setOnClickListener(v -> startOrStop());
        box.addView(toggle);
        status = new TextView(this);
        status.setText("기본 문자 SIM을 확인하세요. 발송 시 요금이 발생할 수 있습니다. 화면을 벗어나면 새 발송을 멈춥니다.");
        box.addView(status);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        setContentView(scroll);
    }

    void startOrStop() {
        if (active) { active=false; toggle.setEnabled(false); return; }
        if (checkSelfPermission("android.permission.SEND_SMS") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.SEND_SMS","android.permission.READ_SMS"}, 1);
            return;
        }
        if (checkSelfPermission("android.permission.READ_SMS") != PackageManager.PERMISSION_GRANTED && !askedRead) {
            askedRead = true;
            requestPermissions(new String[]{"android.permission.READ_SMS"}, 2);
            return;
        }
        String pin = code.getText().toString();
        if (token == null) origin = host.getText().toString().trim().replaceAll("/+$","");
        if (!origin.matches("https://[a-zA-Z0-9.:-]+") || (token==null && !pin.matches("[0-9]{10}"))) {
            status.setText("HTTPS 서버 주소와 코드 10자리를 확인하세요.");
            return;
        }
        if(worker!=null && worker.isAlive())return;
        active=true;
        toggle.setText("발송 중지");
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        worker = new Thread(() -> {
            try {
                if (token==null) {
                    loadKey();
                    JSONObject pair = post("pair",new JSONObject().put("code",pin));
                    token = pair.getString("token");
                    fingerprint = pair.getString("fingerprint").substring(0,16);
                    ui.post(() -> {code.setText("");host.setEnabled(false);code.setEnabled(false);});
                }
                while (active) {
                    JSONObject job=post("claim",new JSONObject());
                    if (job.has("stop")) { show(job.getString("stop")); return; }
                    if (job.has("id")) {
                        String result=active ? send(job) : "failed";
                        reportResult(job,result);
                        if (!result.equals("sent")) {
                            show("발송 실패 또는 결과 불명 · 웹에서 확인하세요.");
                            return;
                        }
                        sent++;
                    }
                    forwardInbox();
                    show("연결됨 · 키 "+fingerprint+"\n앱 발송 처리 "+sent+"건 · 대기 "
                        +job.optInt("pending")+"건 · 예약 "+job.optInt("scheduled")+"건"
                        +(reading() ? "\n받은 문자 전달 "+forwarded+"건" : "\n받은 문자 전달 꺼짐 · 문자 읽기 권한 필요"));
                    Thread.sleep(4000);
                }
                show("발송 중지됨");
            } catch(Exception ex) {
                show("연결 또는 발송 오류 · 웹에서 결과 확인 후 필요 시 앱을 다시 열어 연결하세요.");
            } finally {
                active=false;
                ui.post(() -> {
                    toggle.setEnabled(true);
                    toggle.setText("자동 발송 시작");
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                });
            }
        });
        worker.start();
    }

    void show(String s) { ui.post(() -> status.setText(s)); }

    boolean reading() {
        return checkSelfPermission("android.permission.READ_SMS") == PackageManager.PERMISSION_GRANTED;
    }

    // Forward texts that arrived after the app first connected, oldest first,
    // at most 20 per round. The server ignores duplicates and unknown numbers.
    void forwardInbox() throws Exception {
        if (!reading()) return;
        Uri inbox = Uri.parse("content://sms/inbox");
        if (lastInbox < 0) {
            try (Cursor q = getContentResolver().query(inbox, new String[]{"_id"}, null, null, "_id DESC")) {
                lastInbox = q != null && q.moveToFirst() ? q.getLong(0) : 0;
            }
            return;
        }
        try (Cursor q = getContentResolver().query(inbox,
                new String[]{"_id","address","body","date"}, "_id > ?",
                new String[]{String.valueOf(lastInbox)}, "_id ASC")) {
            for (int n = 0; q != null && n < 20 && active && q.moveToNext(); n++) {
                long id = q.getLong(0);
                String from = q.getString(1) == null ? "" : q.getString(1).replaceAll("[^0-9]", "");
                if (from.startsWith("82")) from = "0" + from.substring(2);
                String body = q.getString(2) == null ? "" : q.getString(2);
                if (body.length() > 1000) body = body.substring(0, 1000);
                if (from.matches("010[0-9]{8}")) {
                    try {
                        post("inbound", new JSONObject().put("sms", String.valueOf(id))
                            .put("from", from).put("text", body).put("at", q.getLong(3)));
                        forwarded++;
                    } catch (IOException error) {
                        // Try the same text again next round; give up on it after 3 tries.
                        inboxFailures = failedInbox == id ? inboxFailures + 1 : 1;
                        failedInbox = id;
                        if (inboxFailures < 3) return;
                    }
                }
                lastInbox = id;
            }
        }
    }
    protected void onPause() { super.onPause(); if(active) toggle.setEnabled(false); active=false; }

    JSONObject post(String path, JSONObject body) throws Exception {
        HttpURLConnection c=(HttpURLConnection)new URL(origin+"/phone/"+path).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type","application/json");
        if(token!=null)c.setRequestProperty("Authorization","Bearer "+token);
        try {
            byte[] request = envelope(path, body);
            c.setFixedLengthStreamingMode(request.length);
            try(OutputStream out=c.getOutputStream()){out.write(request);}
            if(c.getResponseCode()!=200)throw new IOException("Request refused");
            try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
                return new JSONObject(r.readLine());
            }
        } finally { c.disconnect(); }
    }

    // Retry only the acknowledgement. Never submit a second SMS on network failure.
    void reportResult(JSONObject job, String result) throws Exception {
        for (int i=0; i<3; i++) {
            try {
                post("report",new JSONObject().put("id",job.getString("id"))
                    .put("attempt",job.getString("attempt")).put("result",result));
                return;
            } catch (IOException error) {
                if (i==2) throw error;
                show("결과 보고 재시도 중 · 문자는 다시 보내지 않습니다.");
                Thread.sleep(1500L*(i+1));
            }
        }
    }

    String send(JSONObject job) throws Exception {
        if(!job.getString("phone").matches("010[0-9]{8}") ||
           job.getString("body").length()>1600)return "failed";
        SmsManager sms= Build.VERSION.SDK_INT>=31 ? getSystemService(SmsManager.class) : SmsManager.getDefault();
        ArrayList<String> parts=sms.divideMessage(job.getString("body"));
        String action=getPackageName()+"."+UUID.randomUUID();
        ArrayList<PendingIntent> callbacks=new ArrayList<>();
        BlockingQueue<Integer> results=new LinkedBlockingQueue<>();
        BroadcastReceiver receiver=new BroadcastReceiver(){
            public void onReceive(Context c, Intent i){results.offer(getResultCode());}
        };
        if(Build.VERSION.SDK_INT>=33) registerReceiver(receiver,new IntentFilter(action),Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(receiver,new IntentFilter(action));
        try {
            for(int i=0;i<parts.size();i++)
                callbacks.add(PendingIntent.getBroadcast(this,i,new Intent(action).setPackage(getPackageName()),
                    PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_ONE_SHOT));
            if(!active)return "failed";
            sms.sendMultipartTextMessage(job.getString("phone"),null,parts,callbacks,null);
            long deadline=SystemClock.elapsedRealtime()+60000;
            int success=0;
            for(int i=0;i<parts.size();i++){
                Integer r=results.poll(Math.max(0L,deadline-SystemClock.elapsedRealtime()),TimeUnit.MILLISECONDS);
                if(r==null)return "unknown";
                if(r==RESULT_OK)success++;
            }
            return success==parts.size()?"sent":success==0?"failed":"unknown";
        } finally {unregisterReceiver(receiver);}
    }
}
