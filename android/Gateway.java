package kr.daycenter.sms;

import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.widget.*;
import android.telephony.SmsManager;
import android.view.WindowManager;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;

// Session credentials stay in memory. No contact list or sent-message history is stored here.
public class Gateway extends Activity {
    EditText host, code;
    Button toggle;
    TextView status;
    Handler ui = new Handler(Looper.getMainLooper());
    volatile boolean active;
    Thread worker;
    String origin, token;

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
        setContentView(box);
    }

    void startOrStop() {
        if (active) { active=false; toggle.setEnabled(false); return; }
        if (checkSelfPermission("android.permission.SEND_SMS") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.SEND_SMS"}, 1);
            return;
        }
        String pin = code.getText().toString();
        if (token == null) origin = host.getText().toString().trim().replaceAll("/+$","");
        if (!origin.matches("https://[a-zA-Z0-9.:-]+") || (token==null && !pin.matches("[0-9]{10}"))) {
            status.setText("HTTPS 서버 주소와 코드 10자리를 확인하세요.");
            return;
        }
        active=true;
        toggle.setText("발송 중지");
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        worker = new Thread(() -> {
            try {
                if (token==null) {
                    token=post("pair",new JSONObject().put("code",pin)).getString("token");
                    ui.post(() -> {code.setText("");host.setEnabled(false);code.setEnabled(false);});
                }
                while (active) {
                    JSONObject job=post("claim",new JSONObject());
                    if (job.has("id")) {
                        String result=active ? send(job) : "failed";
                        post("report",new JSONObject().put("id",job.getString("id")).put("result",result));
                        if (!result.equals("sent")) {
                            show("발송 실패 또는 결과 불명 · 웹에서 확인하세요.");
                            return;
                        }
                        show("발송 처리 완료 · 다음 문자 대기 중");
                    } else show("연결됨 · 문자 대기 중");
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
            try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes("UTF-8"));}
            try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
                return new JSONObject(r.readLine());
            }
        } finally { c.disconnect(); }
    }

    String send(JSONObject job) throws Exception {
        SmsManager sms=SmsManager.getDefault();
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
            int success=0;
            for(int i=0;i<parts.size();i++){
                Integer r=results.poll(60,TimeUnit.SECONDS);
                if(r==null)return "unknown";
                if(r==RESULT_OK)success++;
            }
            return success==parts.size()?"sent":success==0?"failed":"unknown";
        } finally {unregisterReceiver(receiver);}
    }
}
